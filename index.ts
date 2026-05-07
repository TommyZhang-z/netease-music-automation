import { execFile } from 'node:child_process';
import { appendFile, mkdir, stat } from 'node:fs/promises';
import path from 'node:path';
import { promisify } from 'node:util';
import { chromium } from 'playwright';

const cdpEndpoint = 'http://127.0.0.1:9222';
const playlistUrl =
    'https://music.163.com/#/my/m/music/playlist?id=17951543594';
const outputDir = path.resolve('downloads');
const maxRetries = 3;
const clickDelayMs = 500;
const execFileAsync = promisify(execFile);

await mkdir(outputDir, { recursive: true });

const runId = new Date().toISOString().replace(/[:.]/g, '-');
const jsonLogPath = path.join(outputDir, `download-log-${runId}.jsonl`);
const csvLogPath = path.join(outputDir, `download-summary-${runId}.csv`);

await appendFile(
    csvLogPath,
    'row,songId,songName,status,attempts,bytes,outputPath,error\n'
);

const browser = await chromium.connectOverCDP(cdpEndpoint, { timeout: 10_000 });

try {
    const pages = browser.contexts().flatMap((context) => context.pages());
    const page =
        pages.find((candidate) => candidate.url() === playlistUrl) ??
        pages.find((candidate) => candidate.url().includes('music.163.com')) ??
        pages[0];

    if (!page.url().includes('music.163.com')) {
        await page.goto(playlistUrl);
    }

    await page.waitForLoadState('domcontentloaded').catch(() => {});

    const contentFrame = await waitForContentFrame(page);
    const rowCount = await contentFrame.locator('table.m-table tbody tr').count();
    const limit = parseDownloadLimit(process.argv[2], rowCount);

    console.log(`Page: ${page.url()}`);
    console.log(`Frame: ${contentFrame.url()}`);
    console.log(`Rows found: ${rowCount}`);
    console.log(`Downloading: ${limit} song(s)`);
    console.log(`JSON log: ${jsonLogPath}`);
    console.log(`CSV summary: ${csvLogPath}`);

    let successCount = 0;
    let errorCount = 0;

    for (let rowIndex = 0; rowIndex < limit; rowIndex += 1) {
        const song = await getSongAtRow(contentFrame, rowIndex);
        const result = await downloadSongWithRetries(page, contentFrame, rowIndex, song);

        if (result.status === 'ok') {
            successCount += 1;
            console.log(
                `[OK] ${song.index}. ${song.songName} (${song.songId}) -> ${result.bytes} bytes`
            );
        } else {
            errorCount += 1;
            console.log(
                `[ERR] ${song.index}. ${song.songName} (${song.songId}) -> ${result.error}`
            );
        }

        await appendJsonLog(jsonLogPath, result);
        await appendCsvLog(csvLogPath, result);
    }

    console.log(`Done. Success: ${successCount}, errors: ${errorCount}`);
} finally {
    await browser.close();
}

async function downloadSongWithRetries(page, frame, rowIndex, song) {
    const errors = [];

    for (let attempt = 1; attempt <= maxRetries; attempt += 1) {
        try {
            const mediaResponsePromise = waitForNextNetEaseMediaResponse(page);

            await frame
                .locator('table.m-table tbody tr')
                .nth(rowIndex)
                .locator('[data-res-action="play"]')
                .click({ force: true });

            await page.waitForTimeout(clickDelayMs);

            const mediaResponse = await mediaResponsePromise;
            const mediaUrl = mediaResponse.url();
            const contentType = mediaResponse.headers()['content-type'] ?? '';
            const extension =
                extensionFromContentType(contentType) ?? extensionFromUrl(mediaUrl);
            const outputPath = path.join(
                outputDir,
                `${song.index}-${song.songId}-${safeFilename(song.songName)}.${extension}`
            );

            await downloadMediaWithCurl(
                mediaUrl,
                mediaResponse.request().headers(),
                outputPath
            );

            const downloadedFile = await stat(outputPath);

            return {
                ts: new Date().toISOString(),
                status: 'ok',
                row: song.index,
                rowIndex,
                songId: song.songId,
                songName: song.songName,
                attempts: attempt,
                bytes: downloadedFile.size,
                mediaUrl,
                outputPath,
                error: '',
            };
        } catch (error) {
            const message = error instanceof Error ? error.message : String(error);
            errors.push(`attempt ${attempt}: ${message}`);

            await appendJsonLog(jsonLogPath, {
                ts: new Date().toISOString(),
                status: 'retry',
                row: song.index,
                rowIndex,
                songId: song.songId,
                songName: song.songName,
                attempt,
                error: message,
            });

            await page.waitForTimeout(1000);
        }
    }

    return {
        ts: new Date().toISOString(),
        status: 'error',
        row: song.index,
        rowIndex,
        songId: song.songId,
        songName: song.songName,
        attempts: maxRetries,
        bytes: 0,
        mediaUrl: '',
        outputPath: '',
        error: errors.join(' | '),
    };
}

async function waitForContentFrame(page) {
    for (let attempt = 0; attempt < 50; attempt += 1) {
        const frame =
            page.frames().find((candidate) => candidate.name() === 'contentFrame') ??
            page.frames().find(
                (candidate) =>
                    candidate.url().includes('/my/#/music/playlist') ||
                    candidate.url().includes('/playlist?id=')
            );

        if (frame) {
            await frame.waitForSelector('table.m-table tbody tr', {
                timeout: 10_000,
            });
            return frame;
        }

        await page.waitForTimeout(200);
    }

    throw new Error('Could not find NetEase contentFrame.');
}

async function getSongAtRow(frame, rowIndex) {
    return await frame
        .locator('table.m-table tbody tr')
        .nth(rowIndex)
        .evaluate((row) => {
            const cells = row.querySelectorAll('td');
            const playButton = row.querySelector('[data-res-action="play"]');
            const shareButton = row.querySelector('[data-res-action="share"]');
            const songLink = cells[1]?.querySelector('a[href*="/song?id="]');

            return {
                index: Number(row.querySelector('.num')?.textContent?.trim()),
                songId:
                    playButton?.getAttribute('data-res-id') ??
                    songLink?.getAttribute('href')?.match(/\d+/)?.[0] ??
                    'unknown',
                songName:
                    shareButton?.getAttribute('data-res-name') ??
                    songLink?.querySelector('b')?.getAttribute('title') ??
                    songLink?.textContent?.replace(/\s+/g, ' ').trim() ??
                    'unknown',
            };
        });
}

async function waitForNextNetEaseMediaResponse(page) {
    return await page.waitForResponse(
        (response) =>
            response.status() < 400 &&
            /^https:\/\/m\d+\.music\.126\.net\/.+\.(m4a|mp3|aac|flac|wav)(\?|$)/i.test(
                response.url()
            ),
        { timeout: 15_000 }
    );
}

async function downloadMediaWithCurl(url, originalHeaders, outputPath) {
    await execFileAsync(
        'curl',
        [
            '--fail',
            '--location',
            '--connect-timeout',
            '10',
            '--max-time',
            '240',
            '--retry',
            '0',
            '--output',
            outputPath,
            '--header',
            `Accept: ${originalHeaders.accept ?? '*/*'}`,
            '--header',
            `Range: ${originalHeaders.range ?? 'bytes=0-'}`,
            '--header',
            `Referer: ${originalHeaders.referer ?? 'https://music.163.com/'}`,
            '--user-agent',
            originalHeaders['user-agent'] ??
                'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 Chrome Safari/537.36',
            url,
        ],
        { maxBuffer: 1024 * 1024 * 10 }
    );
}

async function appendJsonLog(logPath, entry) {
    await appendFile(logPath, `${JSON.stringify(entry)}\n`);
}

async function appendCsvLog(logPath, result) {
    await appendFile(
        logPath,
        [
            result.row,
            result.songId,
            csvEscape(result.songName),
            result.status,
            result.attempts,
            result.bytes,
            csvEscape(result.outputPath),
            csvEscape(result.error),
        ].join(',') + '\n'
    );
}

function parseDownloadLimit(value, rowCount) {
    if (!value || value === '1') return 1;
    if (value.toLowerCase() === 'all') return rowCount;

    const parsed = Number(value);

    if (!Number.isInteger(parsed) || parsed < 1) {
        throw new Error('Usage: bun run start -- 1 | 10 | all');
    }

    return Math.min(parsed, rowCount);
}

function extensionFromContentType(contentType) {
    if (/mpeg|mp3/i.test(contentType)) return 'mp3';
    if (/mp4|m4a/i.test(contentType)) return 'm4a';
    if (/aac/i.test(contentType)) return 'aac';
    if (/flac/i.test(contentType)) return 'flac';
    if (/wav/i.test(contentType)) return 'wav';
    return undefined;
}

function extensionFromUrl(url) {
    const match = new URL(url).pathname.match(/\.([a-z0-9]+)$/i);
    return match?.[1] ?? 'audio';
}

function safeFilename(value) {
    return value
        .replace(/[\\/:*?"<>|]/g, '_')
        .replace(/\s+/g, ' ')
        .trim()
        .slice(0, 120);
}

function csvEscape(value) {
    const text = String(value ?? '');
    return /[",\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}
