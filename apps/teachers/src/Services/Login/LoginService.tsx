import axios from 'axios';

interface LoginParams {
  username: string;
  password: string;
}

export const getToken = async ({ username }: LoginParams) => {
  try {
    const response = await axios.post('/api/auth/token', { username });

    return response?.data;
  } catch (error) {
    console.log(error);
  }
};
