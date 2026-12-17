import { describe, expect, it } from "bun:test";
import { signInConfig } from "./config";

const full = {
  SIGNIN_URL: "http://auth_auth-signin:8080/",
  SIGNIN_KEY: "k".repeat(32),
  SIGNIN_ISSUER: "https://auth.example.com",
  SIGNIN_CLIENT_ID: "123",
  SIGNIN_CLIENT_SECRET: "secret",
  API_PUBLIC_ORIGIN: "https://ntumie.example",
};

describe("signInConfig", () => {
  it("is null when nothing is set", () => {
    expect(signInConfig({})).toBeNull();
  });

  it("reads every setting, with the callback on the API's public origin", () => {
    expect(signInConfig(full)).toEqual({
      serviceUrl: "http://auth_auth-signin:8080",
      key: "k".repeat(32),
      issuer: "https://auth.example.com",
      clientId: "123",
      clientSecret: "secret",
      redirectUri: "https://ntumie.example/api/v1/auth/callback",
    });
  });

  it("refuses some settings without the rest", () => {
    expect(() => signInConfig({ SIGNIN_URL: full.SIGNIN_URL })).toThrow(
      "missing SIGNIN_KEY, SIGNIN_ISSUER, SIGNIN_CLIENT_ID, SIGNIN_CLIENT_SECRET",
    );
  });

  it("refuses a short key and a URL with a query", () => {
    expect(() => signInConfig({ ...full, SIGNIN_KEY: "short" })).toThrow("at least 32");
    expect(() => signInConfig({ ...full, SIGNIN_ISSUER: "https://auth.example.com/?x=1" })).toThrow(
      "SIGNIN_ISSUER",
    );
  });
});
