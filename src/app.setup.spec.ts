import type { INestApplication } from '@nestjs/common';
import type { Request, RequestHandler, Response } from 'express';
import { Readable } from 'node:stream';
import { configureRequestBodyParsers, shouldServeLocalStorage, shouldServeVpsStaticStorage } from './app.setup';

describe('request body limits', () => {
  it('accepts attachment JSON above the general request limit only on listed routes', async () => {
    const registered: Array<{ path: string | null; parser: RequestHandler }> = [];
    const app = {
      use: (pathOrParser: string | RequestHandler, parser?: RequestHandler) => {
        registered.push(typeof pathOrParser === 'string' ? { path: pathOrParser, parser: parser! } : { path: null, parser: pathOrParser });
      },
    } as unknown as INestApplication;
    configureRequestBodyParsers(app);

    async function parse(path: string, size: number) {
      const body = Buffer.from(JSON.stringify({ attachments: [{ dataUrl: 'x'.repeat(size) }] }));
      const stream = Readable.from([body]) as Request;
      Object.assign(stream, { headers: { 'content-type': 'application/json', 'content-length': String(body.length) }, method: 'POST', url: path });
      const parser = registered.find((entry) => entry.path && path.startsWith(entry.path))?.parser ?? registered.find((entry) => entry.path === null)!.parser;
      await new Promise<void>((resolve, reject) =>
        parser(stream, {} as Response, (error?: unknown) => {
          if (error) {
            reject(error instanceof Error ? error : new Error('Failed to parse request body.'));
            return;
          }
          resolve();
        }),
      );
      return stream.body;
    }

    await expect(parse('/api/v1/cash-receipts/bank-deposit', 6_800_000)).resolves.toMatchObject({ attachments: [{ dataUrl: expect.any(String) }] });
    // 10 MB of files, base64-encoded.
    const filesSize = Math.ceil((10 * 1024 * 1024 * 4) / 3);
    for (const path of ['inventory/delivery-receipt', 'sales/billing-invoice', 'general-journal/journal-voucher', 'cash-receipts/post-dated-check']) {
      await expect(parse(`/api/v1/${path}`, filesSize)).resolves.toMatchObject({ attachments: [{ dataUrl: expect.any(String) }] });
      await expect(parse(`/api/v1/${path}/31`, filesSize)).resolves.toBeDefined();
    }
    await expect(parse('/api/v1/other', 150_000)).rejects.toMatchObject({ status: 413 });
  });
});

describe('shouldServeLocalStorage', () => {
  it('enables static storage for /storage URLs', () => {
    expect(shouldServeLocalStorage('http://localhost:3000/storage')).toBe(true);
    expect(shouldServeLocalStorage('http://127.0.0.1:3000/storage')).toBe(true);
    expect(shouldServeLocalStorage('https://gr8booksneo-storage.integr8.com.ph/storage')).toBe(true);
  });

  it('does not enable static storage for non-storage public URL paths', () => {
    expect(shouldServeLocalStorage('http://gr8booksneo-storage.integr8.com.ph')).toBe(false);
    expect(shouldServeLocalStorage('http://localhost:3000/api/storage')).toBe(false);
    expect(shouldServeLocalStorage('http://localhost:3000')).toBe(false);
  });
});

describe('shouldServeVpsStaticStorage', () => {
  it('enables VPS static storage when vps provider has root and /storage public URL', () => {
    expect(
      shouldServeVpsStaticStorage({
        provider: 'vps',
        publicUrl: 'https://gr8booksneo-storage.integr8.com.ph/storage',
        storageRoot: 'I:\\Gr8BooksNeo\\storage',
      }),
    ).toBe(true);
  });

  it('enables localhost static storage when vps provider has root and /storage public URL', () => {
    expect(
      shouldServeVpsStaticStorage({
        provider: 'vps',
        publicUrl: 'http://localhost:3003/storage',
        storageRoot: './storage',
      }),
    ).toBe(true);
  });

  it('does not enable static storage for non-vps providers', () => {
    expect(
      shouldServeVpsStaticStorage({
        provider: 'supabase',
        publicUrl: 'https://gr8booksneo-storage.integr8.com.ph/storage',
        storageRoot: 'I:\\Gr8BooksNeo\\storage',
      }),
    ).toBe(false);
  });

  it('does not enable static storage without a root or /storage public URL', () => {
    expect(
      shouldServeVpsStaticStorage({
        provider: 'vps',
        publicUrl: 'https://gr8booksneo-storage.integr8.com.ph/storage',
        storageRoot: '',
      }),
    ).toBe(false);
    expect(
      shouldServeVpsStaticStorage({
        provider: 'vps',
        publicUrl: 'https://gr8booksneo-storage.integr8.com.ph',
        storageRoot: 'I:\\Gr8BooksNeo\\storage',
      }),
    ).toBe(false);
  });
});
