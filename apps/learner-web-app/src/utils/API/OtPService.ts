import { API_ENDPOINTS, INTERFACE_API_ENDPOINTS } from "./EndUrls";
import { post } from "./RestClient";

interface SendOTPParams {
  /** 10-digit number. Give mobile, whatsapp or both: the OTP is asked for on WhatsApp on whichever is given. */
  mobile?: string;
  /** WhatsApp number; defaults to the mobile number. The backend falls back to SMS if WhatsApp fails. */
  whatsapp?: string;
  reason: string;
}
interface VerifyOTPParams {
  mobile: string;
  reason: string;
  otp: string;
  hash: string;
  username?: string;
}

interface SendOtpInterfaceParams {
  mobile: string;
  reason: string;
  key: string;
  replacements: {
    "{eventName}": string;
    "{programName}": string;
  };
}

export const sendOTP = async ({
  mobile,
  whatsapp,
  reason,
}: SendOTPParams): Promise<any> => {
  const apiUrl: string = API_ENDPOINTS.sendOTP;

  try {
    // Ask for WhatsApp first (same number unless given); the backend falls back to SMS on failure
    const number = whatsapp || mobile;
    const response = await post(apiUrl, { mobile: mobile || number, whatsapp: number, reason });
    return response?.data;
  } catch (error) {
    console.error("error in login", error);
    throw error;
  }
};

export const sendOtpInterface = async ({
  mobile,
  reason,
  key,
  replacements,
}: SendOtpInterfaceParams): Promise<any> => {
  const apiUrl: string = INTERFACE_API_ENDPOINTS.sendOtp;

  try {
    const response = await post(apiUrl, {
      mobile,
      reason,
      key,
      replacements,
    });
    return response?.data;
  } catch (error) {
    console.error("error in sending OTP via interface API", error);
    throw error;
  }
};

export const verifyOTP = async ({
  mobile,
  reason,
  otp,
  hash,
  username,
}: VerifyOTPParams): Promise<any> => {
  const apiUrl: string = API_ENDPOINTS.verifyOTP;

  try {
    const response = await post(apiUrl, {
      mobile,
      reason,
      otp,
      hash,
      username,
    });
    return response?.data;
  } catch (error) {
    console.error("error in login", error);
    throw error;
  }
};
