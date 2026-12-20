import axios from 'axios';
import type { NextApiRequest, NextApiResponse } from 'next';

export default async function handler(
  req: NextApiRequest,
  res: NextApiResponse
) {
  if (req.method !== 'POST') {
    res.setHeader('Allow', ['POST']);
    return res.status(405).json({ error: 'Method not allowed' });
  }

  const username =
    typeof req.body?.username === 'string' ? req.body.username.trim() : '';

  if (!username) {
    return res.status(400).json({ error: 'username is required' });
  }

  const baseUrl =
    process.env.KEYCLOAK_BASE_URL || process.env.NEXT_PUBLIC_BASE_URL;
  const clientId = process.env.CLIENT_ID || process.env.NEXT_PUBLIC_CLIENT_ID;
  const clientSecret = process.env.CLIENT_SECRET;
  const grantType =
    process.env.GRANT_TYPE || process.env.NEXT_PUBLIC_GRANT_TYPE;

  if (!baseUrl || !clientId || !clientSecret || !grantType) {
    return res
      .status(500)
      .json({ error: 'Authentication service is not configured' });
  }

  const data = new URLSearchParams({
    client_id: clientId,
    client_secret: clientSecret,
    grant_type: grantType,
    username,
  });

  try {
    const response = await axios.post(
      `${baseUrl}/auth/realms/sunbird/protocol/openid-connect/token`,
      data,
      {
        headers: {
          'Content-Type': 'application/x-www-form-urlencoded',
        },
      }
    );

    return res.status(200).json(response.data);
  } catch (error) {
    const status =
      axios.isAxiosError(error) && error.response?.status
        ? error.response.status
        : 502;

    if (status >= 400 && status < 500) {
      return res.status(status).json({ error: 'Token exchange failed' });
    }

    return res
      .status(502)
      .json({ error: 'Unable to reach authentication service' });
  }
}
