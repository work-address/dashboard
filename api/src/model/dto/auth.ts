import { Exclude, Expose } from 'class-transformer'
import {
  IsBoolean,
  IsNotEmpty,
  IsOptional,
  IsString,
  Matches,
} from 'class-validator'

import { User } from '@/entity/user'

const EVM_ADDRESS = /^0[Xx][\dA-Fa-f]{40}$/

export class AuthForgotPasswordDto {
  @IsString()
  @IsNotEmpty()
  emailOrPhone: string
}

export class AuthEthLoginDto {
  @IsString()
  @IsNotEmpty()
  signature: string

  // Only Google may put an email in `User.address`.
  @IsString()
  @Matches(EVM_ADDRESS)
  address: string
}

export class AuthGoogleLoginDto {
  /** The ID token Google's sign-in button gives the browser. */
  @IsString()
  @IsNotEmpty()
  credential: string
}

export class AuthMethodsDto {
  /** Absent where this deployment doesn't offer Google sign-in. */
  @IsString()
  @IsOptional()
  googleClientId?: string
}

/**
 * The signed-in user, with what the dashboard needs to know of this server.
 * `@Exclude` is not inherited: without its own, every column of the user that
 * is kept private would be sent.
 */
@Exclude()
export class SignedInUserDto extends User {
  /**
   * Whether this server sells Premium. Without it `premium` says nothing: a
   * self-hosted server never sets it and limits nobody.
   */
  @Expose({ groups: ['me'] })
  @IsBoolean()
  billing: boolean
}

export class AuthNonceRequestDto {
  @IsString()
  @Matches(EVM_ADDRESS)
  address: string
}

export class AuthRefreshTokenDto {
  @IsString()
  @IsNotEmpty()
  refreshToken: string
}
