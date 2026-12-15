export interface YunoClientConfig {
  accountCode: string;
  publicApiKey: string;
  privateSecretKey: string;
  /** Per-request limit for Yuno API calls. Default 30 s. */
  requestTimeoutMs?: number;
}

export type YunoApiResponse<T> = { body: T; status: number; headers: Record<string, string> };

export type ApiKeyPrefixToEnvironmentSuffix = {
  dev: "-dev";
  staging: "-staging";
  sandbox: "-sandbox";
  prod: "";
};
export type ApiKeyPrefix = keyof ApiKeyPrefixToEnvironmentSuffix;
export type EnvironmentSuffix = ApiKeyPrefixToEnvironmentSuffix[ApiKeyPrefix];
