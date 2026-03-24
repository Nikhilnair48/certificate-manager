declare namespace NodeJS {
  interface ProcessEnv {
    LOG_LEVEL?: string;
    SERVICE_KEY?: string;

    ACCESS_TTL?: string;
    REFRESH_TTL?: string;
    ACCESS_SECRET?: string;
    REFRESH_SECRET?: string;

    MFA_TOKEN_TTL?: string;

    OTP_PEPPER?: string;
    OTP_TTL_MINUTES?: string;
  }
}