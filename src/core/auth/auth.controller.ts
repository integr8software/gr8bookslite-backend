import { Body, Controller, Get, Patch, Post, Query, Req, Res, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import { SkipThrottle, Throttle } from '@nestjs/throttler';
import type { Request, Response } from 'express';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { Public } from '../../common/decorators/public.decorator';
import type { AuthUser } from '../../common/interfaces/auth-user.interface';
import { AuthService } from './auth.service';
import { ActivateWorkspaceUserDto } from './dto/activate-workspace-user.dto';
import { ChangeAuthenticatedPasswordDto } from './dto/change-authenticated-password.dto';
import { ChangeVerificationEmailDto } from './dto/change-verification-email.dto';
import { ExchangeGoogleSessionDto } from './dto/exchange-google-session.dto';
import { ForgotPasswordDto } from './dto/forgot-password.dto';
import { LoginDto } from './dto/login.dto';
import { RegisterDto } from './dto/register.dto';
import { ResendVerificationDto } from './dto/resend-verification.dto';
import { ResetPasswordDto } from './dto/reset-password.dto';
import { SwitchCompanyContextDto } from './dto/switch-company-context.dto';
import { VerifyForgotPasswordCodeDto } from './dto/verify-forgot-password-code.dto';
import { VerifyPasswordChangeCodeDto } from './dto/verify-password-change-code.dto';
import { VerifyEmailDto } from './dto/verify-email.dto';
import { JwtAuthGuard } from './guards/jwt-auth.guard';

@ApiTags('Auth')
@Controller({
  path: 'auth',
  version: '1',
})
export class AuthController {
  constructor(private readonly authService: AuthService) {}

  @Public()
  @Throttle({
    default: {
      limit: 10,
      ttl: 60_000,
    },
  })
  @Post('register')
  @ApiOperation({ summary: 'Register a new user account' })
  @ApiOkResponse({ description: 'Registration submitted.' })
  register(@Body() dto: RegisterDto) {
    return this.authService.register(dto);
  }

  @Public()
  @Throttle({
    default: {
      limit: 10,
      ttl: 60_000,
    },
  })
  @Post('verify-email')
  @ApiOperation({ summary: 'Verify user email address' })
  @ApiOkResponse({ description: 'Email verified.' })
  verifyEmail(@Body() dto: VerifyEmailDto) {
    return this.authService.verifyEmail(dto);
  }

  @Public()
  @Throttle({
    default: {
      limit: 5,
      ttl: 60_000,
    },
  })
  @Post('resend-verification')
  @ApiOperation({ summary: 'Resend email verification code' })
  @ApiOkResponse({ description: 'Verification code resent.' })
  resendVerification(@Body() dto: ResendVerificationDto) {
    return this.authService.resendVerification(dto);
  }

  @Public()
  @Throttle({
    default: {
      limit: 5,
      ttl: 60_000,
    },
  })
  @Post('change-verification-email')
  @ApiOperation({ summary: 'Change unverified user email address' })
  @ApiOkResponse({ description: 'Verification email updated.' })
  changeVerificationEmail(@Body() dto: ChangeVerificationEmailDto) {
    return this.authService.changeVerificationEmail(dto);
  }

  @Public()
  @Throttle({
    default: {
      limit: 5,
      ttl: 60_000,
    },
  })
  @Post('forgot-password')
  @ApiOperation({ summary: 'Request password reset code' })
  @ApiOkResponse({ description: 'Password reset code sent.' })
  forgotPassword(@Body() dto: ForgotPasswordDto) {
    return this.authService.forgotPassword(dto);
  }

  @Public()
  @Throttle({
    default: {
      limit: 5,
      ttl: 60_000,
    },
  })
  @Post('resend-forgot-password')
  @ApiOperation({ summary: 'Resend password reset code' })
  @ApiOkResponse({ description: 'Password reset code resent.' })
  resendForgotPassword(@Body() dto: ForgotPasswordDto) {
    return this.authService.resendForgotPassword(dto);
  }

  @Public()
  @Throttle({
    default: {
      limit: 10,
      ttl: 60_000,
    },
  })
  @Post('verify-forgot-password-code')
  @ApiOperation({ summary: 'Verify password reset code' })
  @ApiOkResponse({ description: 'Password reset code verified.' })
  verifyForgotPasswordCode(@Body() dto: VerifyForgotPasswordCodeDto) {
    return this.authService.verifyForgotPasswordCode(dto);
  }

  @Public()
  @Throttle({
    default: {
      limit: 10,
      ttl: 60_000,
    },
  })
  @Post('reset-password')
  @ApiOperation({ summary: 'Reset user password with verified code' })
  @ApiOkResponse({ description: 'Password reset.' })
  resetPassword(@Body() dto: ResetPasswordDto) {
    return this.authService.resetPassword(dto);
  }

  @Public()
  @Throttle({
    default: {
      limit: 10,
      ttl: 60_000,
    },
  })
  @Post('workspace-invitation/activate')
  @ApiOperation({ summary: 'Activate invited workspace user account' })
  @ApiOkResponse({ description: 'Workspace invitation activated.' })
  activateWorkspaceUser(@Body() dto: ActivateWorkspaceUserDto) {
    return this.authService.activateWorkspaceUser(dto);
  }

  @Public()
  @Throttle({
    default: {
      limit: 10,
      ttl: 60_000,
    },
  })
  @Post('login')
  @ApiOperation({ summary: 'Authenticate user with email and password' })
  @ApiOkResponse({ description: 'User authenticated.' })
  login(@Body() dto: LoginDto) {
    return this.authService.login(dto);
  }

  @Public()
  @Throttle({
    default: {
      limit: 30,
      ttl: 60_000,
    },
  })
  @Get('google')
  @ApiOperation({ summary: 'Begin Google OAuth authentication flow' })
  @ApiOkResponse({ description: 'Redirected to Google OAuth.' })
  googleAuth(@Query('mode') mode: string | undefined, @Res() response: Response) {
    response.redirect(this.authService.beginGoogleAuth(mode));
  }

  @Public()
  @Throttle({
    default: {
      limit: 30,
      ttl: 60_000,
    },
  })
  @Get('google/callback')
  @ApiOperation({ summary: 'Handle Google OAuth callback' })
  @ApiOkResponse({ description: 'Google OAuth callback processed.' })
  async googleAuthCallback(
    @Query('code') code: string | undefined,
    @Query('state') state: string | undefined,
    @Query('error') error: string | undefined,
    @Res() response: Response,
  ) {
    response.redirect(
      await this.authService.handleGoogleCallback({
        code,
        state,
        error,
      }),
    );
  }

  @Public()
  @Throttle({
    default: {
      limit: 30,
      ttl: 60_000,
    },
  })
  @Post('google/session')
  @ApiOperation({ summary: 'Exchange Google OAuth handoff code for session' })
  @ApiOkResponse({ description: 'Google OAuth session exchanged.' })
  exchangeGoogleSession(@Body() dto: ExchangeGoogleSessionDto) {
    return this.authService.exchangeGoogleSession(dto.handoffCode);
  }

  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  @Post('logout')
  @ApiOperation({ summary: 'Log out current user session' })
  @ApiOkResponse({ description: 'User logged out.' })
  logout(@CurrentUser() user: AuthUser, @Req() request: Request) {
    return this.authService.logout(user, {
      ipAddress: getRequestIpAddress(request),
      userAgent: request.headers['user-agent'] ?? null,
    });
  }

  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  @SkipThrottle()
  @Get('me')
  @ApiOperation({ summary: 'Get current authenticated user profile' })
  @ApiOkResponse({ description: 'Authenticated user profile retrieved.' })
  me(@CurrentUser() user: AuthUser) {
    return this.authService.getProfile(user);
  }

  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  @SkipThrottle()
  @Post('context/company')
  @ApiOperation({ summary: 'Switch active company context' })
  @ApiOkResponse({ description: 'Active company context switched.' })
  async switchCompanyContext(@CurrentUser() user: AuthUser, @Body() dto: SwitchCompanyContextDto) {
    return this.authService.switchCompanyContext(user, dto.companyId);
  }

  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  @Post('me/password/otp')
  @ApiOperation({ summary: 'Request OTP for authenticated password change' })
  @ApiOkResponse({ description: 'Password change OTP sent.' })
  requestPasswordChangeOtp(@CurrentUser() user: AuthUser) {
    return this.authService.requestPasswordChangeOtp(user);
  }

  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  @Post('me/password/verify-otp')
  @ApiOperation({ summary: 'Verify OTP for authenticated password change' })
  @ApiOkResponse({ description: 'Password change OTP verified.' })
  verifyPasswordChangeOtp(@CurrentUser() user: AuthUser, @Body() dto: VerifyPasswordChangeCodeDto) {
    return this.authService.verifyPasswordChangeOtp(user, dto);
  }

  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  @Patch('me/password')
  @ApiOperation({ summary: 'Change authenticated user password' })
  @ApiOkResponse({ description: 'Authenticated user password changed.' })
  changeAuthenticatedPassword(@CurrentUser() user: AuthUser, @Body() dto: ChangeAuthenticatedPasswordDto) {
    return this.authService.changeAuthenticatedPassword(user, dto);
  }
}

function getRequestIpAddress(request: Request) {
  const forwardedFor = request.headers['x-forwarded-for'];

  if (typeof forwardedFor === 'string' && forwardedFor.trim()) {
    return forwardedFor.split(',')[0]?.trim() || null;
  }

  return request.ip ?? request.socket.remoteAddress ?? null;
}
