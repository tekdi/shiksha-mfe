import axios from 'axios';
import type { NextApiRequest, NextApiResponse } from 'next';
import handler from '../src/pages/api/auth/token';
import { getToken } from '../src/Services/Login/LoginService';

jest.mock('axios', () => {
  const actual = jest.requireActual('axios');
  return {
    __esModule: true,
    default: {
      ...actual,
      post: jest.fn(),
      isAxiosError: actual.isAxiosError,
    },
    post: jest.fn(),
    isAxiosError: actual.isAxiosError,
  };
});

const mockedPost = axios.post as jest.MockedFunction<typeof axios.post>;

function createMockRes() {
  const res = {
    statusCode: 200,
    headers: {} as Record<string, unknown>,
    body: undefined as unknown,
    setHeader(key: string, value: unknown) {
      this.headers[key] = value;
      return this;
    },
    status(code: number) {
      this.statusCode = code;
      return this;
    },
    json(payload: unknown) {
      this.body = payload;
      return this;
    },
  };
  return res as unknown as NextApiResponse & {
    statusCode: number;
    headers: Record<string, unknown>;
    body: unknown;
  };
}

describe('teachers /api/auth/token handler', () => {
  const originalEnv = process.env;

  beforeEach(() => {
    jest.clearAllMocks();
    process.env = {
      ...originalEnv,
      KEYCLOAK_BASE_URL: 'https://auth.example.com',
      CLIENT_ID: 'teachers-client',
      CLIENT_SECRET: 'super-secret-value',
      GRANT_TYPE: 'password',
    };
  });

  afterAll(() => {
    process.env = originalEnv;
  });

  it('rejects non-POST requests with 405', async () => {
    const req = { method: 'GET', body: {} } as NextApiRequest;
    const res = createMockRes();

    await handler(req, res);

    expect(res.statusCode).toBe(405);
    expect(res.headers.Allow).toEqual(['POST']);
    expect(res.body).toEqual({ error: 'Method not allowed' });
    expect(mockedPost).not.toHaveBeenCalled();
  });

  it('rejects missing or blank username with 400', async () => {
    const req = { method: 'POST', body: { username: '   ' } } as NextApiRequest;
    const res = createMockRes();

    await handler(req, res);

    expect(res.statusCode).toBe(400);
    expect(res.body).toEqual({ error: 'username is required' });
    expect(mockedPost).not.toHaveBeenCalled();
  });

  it('returns 500 when server-only CLIENT_SECRET is missing even if NEXT_PUBLIC_CLIENT_SECRET is set', async () => {
    delete process.env.CLIENT_SECRET;
    process.env.NEXT_PUBLIC_CLIENT_SECRET = 'must-not-be-used';

    const req = {
      method: 'POST',
      body: { username: 'teacher1' },
    } as NextApiRequest;
    const res = createMockRes();

    await handler(req, res);

    expect(res.statusCode).toBe(500);
    expect(res.body).toEqual({
      error: 'Authentication service is not configured',
    });
    expect(mockedPost).not.toHaveBeenCalled();
  });

  it('exchanges token server-side using CLIENT_SECRET and returns response data', async () => {
    const tokenPayload = { access_token: 'abc', expires_in: 300 };
    mockedPost.mockResolvedValueOnce({ data: tokenPayload });

    const req = {
      method: 'POST',
      body: { username: ' teacher1 ' },
    } as NextApiRequest;
    const res = createMockRes();

    await handler(req, res);

    expect(mockedPost).toHaveBeenCalledTimes(1);
    const [url, body, config] = mockedPost.mock.calls[0];
    expect(url).toBe(
      'https://auth.example.com/auth/realms/sunbird/protocol/openid-connect/token'
    );
    expect(body).toBeInstanceOf(URLSearchParams);
    expect((body as URLSearchParams).get('client_id')).toBe('teachers-client');
    expect((body as URLSearchParams).get('client_secret')).toBe(
      'super-secret-value'
    );
    expect((body as URLSearchParams).get('grant_type')).toBe('password');
    expect((body as URLSearchParams).get('username')).toBe('teacher1');
    expect(config).toEqual({
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
      },
    });
    expect(res.statusCode).toBe(200);
    expect(res.body).toEqual(tokenPayload);
  });

  it('returns 502 without leaking secrets when upstream fails with a server error', async () => {
    mockedPost.mockRejectedValueOnce(new Error('network down'));

    const req = {
      method: 'POST',
      body: { username: 'teacher1' },
    } as NextApiRequest;
    const res = createMockRes();

    await handler(req, res);

    expect(res.statusCode).toBe(502);
    expect(res.body).toEqual({
      error: 'Unable to reach authentication service',
    });
    expect(JSON.stringify(res.body)).not.toContain('super-secret-value');
  });
});

describe('teachers LoginService getToken', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('posts username to /api/auth/token instead of calling Keycloak directly', async () => {
    const tokenPayload = { access_token: 'xyz' };
    mockedPost.mockResolvedValueOnce({ data: tokenPayload });

    const result = await getToken({ username: 'teacher1', password: 'ignored' });

    expect(mockedPost).toHaveBeenCalledWith('/api/auth/token', {
      username: 'teacher1',
    });
    expect(result).toEqual(tokenPayload);
  });
});
