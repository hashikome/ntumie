import { Global, Module } from "@nestjs/common";
import { SignInClient } from "./client";
import { signInConfig } from "./config";
import { Oidc } from "./oidc";
import { SignInController } from "./sign-in.controller";
import { SIGN_IN_CLIENT, SIGN_IN_OIDC, SignInService } from "./sign-in.service";

/** Auth's sign-in service and the product's OIDC application; none when sign-in isn't configured. */
@Global()
@Module({
  controllers: [SignInController],
  providers: [
    {
      provide: SIGN_IN_CLIENT,
      useFactory: () => {
        const config = signInConfig();
        return config ? new SignInClient(config) : null;
      },
    },
    {
      provide: SIGN_IN_OIDC,
      useFactory: () => {
        const config = signInConfig();
        return config ? new Oidc(config) : null;
      },
    },
    SignInService,
  ],
  exports: [SignInService, SIGN_IN_CLIENT],
})
export class SignInModule {}
