import { IsOptional, IsString, Length, MinLength } from "class-validator";

export class LoginDto {
  @IsString()
  @MinLength(2)
  email!: string;

  @IsString()
  @MinLength(6)
  password!: string;

  @IsOptional()
  @IsString()
  @Length(6, 6)
  mfaCode?: string;
}

export class MfaVerifyDto {
  @IsString()
  @Length(6, 6)
  code!: string;
}

export class UpdateCredentialsDto {
  @IsString()
  @MinLength(6)
  currentPassword!: string;

  @IsOptional()
  @IsString()
  @MinLength(3)
  email?: string;

  @IsOptional()
  @IsString()
  @MinLength(2)
  fullName?: string;

  @IsOptional()
  @IsString()
  @MinLength(6)
  newPassword?: string;
}
