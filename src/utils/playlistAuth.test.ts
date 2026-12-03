import assert from 'node:assert/strict';
import test from 'node:test';
import type express from 'express';
import { createPlaylistAuthMiddleware, extractBearerToken } from './playlistAuth';

function createMockRes() {
  let statusCode = 200;
  let jsonBody: unknown = null;
  const res = {
    status(code: number) {
      statusCode = code;
      return this;
    },
    json(body: unknown) {
      jsonBody = body;
      return this;
    },
  } as unknown as express.Response;
  return {
    res,
    getStatus: () => statusCode,
    getBody: () => jsonBody,
  };
}

test('extractBearerToken parses valid Bearer tokens and rejects malformed headers', () => {
  assert.equal(extractBearerToken('Bearer abc.def.ghi'), 'abc.def.ghi');
  assert.equal(extractBearerToken('bearer   token-123  '), 'token-123');
  assert.equal(extractBearerToken('Basic abc'), null);
  assert.equal(extractBearerToken('Bearer '), null);
  assert.equal(extractBearerToken(undefined), null);
});

test('playlistAuthMiddleware rejects all requests when ALLOWED_UID is unset or empty', async () => {
  let verifyCalled = false;
  let nextCalled = false;
  const middleware = createPlaylistAuthMiddleware({
    getAllowedUid: () => undefined,
    verifyIdToken: async () => {
      verifyCalled = true;
      return { uid: 'user-1' };
    },
  });

  const mock = createMockRes();
  const req = { headers: { authorization: 'Bearer valid-token' } } as unknown as express.Request;
  await middleware(req, mock.res, () => {
    nextCalled = true;
  });

  assert.equal(mock.getStatus(), 403);
  assert.equal(verifyCalled, false);
  assert.equal(nextCalled, false);
});

test('playlistAuthMiddleware rejects missing Authorization header with 401', async () => {
  let nextCalled = false;
  const middleware = createPlaylistAuthMiddleware({
    getAllowedUid: () => 'allowed-uid-123',
    verifyIdToken: async () => ({ uid: 'allowed-uid-123' }),
  });

  const mock = createMockRes();
  const req = { headers: {} } as unknown as express.Request;
  await middleware(req, mock.res, () => {
    nextCalled = true;
  });

  assert.equal(mock.getStatus(), 401);
  assert.equal(nextCalled, false);
});

test('playlistAuthMiddleware rejects invalid token with 401 and mismatched UID with 403', async () => {
  const middlewareInvalid = createPlaylistAuthMiddleware({
    getAllowedUid: () => 'allowed-uid-123',
    verifyIdToken: async () => {
      throw new Error('invalid token');
    },
  });

  const mockInvalid = createMockRes();
  await middlewareInvalid(
    { headers: { authorization: 'Bearer bad' } } as unknown as express.Request,
    mockInvalid.res,
    () => {}
  );
  assert.equal(mockInvalid.getStatus(), 401);

  const middlewareWrongUid = createPlaylistAuthMiddleware({
    getAllowedUid: () => 'allowed-uid-123',
    verifyIdToken: async () => ({ uid: 'other-uid-999' }),
  });

  let nextCalled = false;
  const mockWrongUid = createMockRes();
  await middlewareWrongUid(
    { headers: { authorization: 'Bearer good-other' } } as unknown as express.Request,
    mockWrongUid.res,
    () => {
      nextCalled = true;
    }
  );
  assert.equal(mockWrongUid.getStatus(), 403);
  assert.equal(nextCalled, false);
});

test('playlistAuthMiddleware allows request when Firebase ID token uid matches ALLOWED_UID', async () => {
  let nextCalled = false;
  let verifiedToken = '';
  const middleware = createPlaylistAuthMiddleware({
    getAllowedUid: () => 'allowed-uid-123',
    verifyIdToken: async (token) => {
      verifiedToken = token;
      return { uid: 'allowed-uid-123' };
    },
  });

  const mock = createMockRes();
  await middleware(
    { headers: { authorization: 'Bearer valid-firebase-jwt' } } as unknown as express.Request,
    mock.res,
    () => {
      nextCalled = true;
    }
  );

  assert.equal(verifiedToken, 'valid-firebase-jwt');
  assert.equal(nextCalled, true);
});
