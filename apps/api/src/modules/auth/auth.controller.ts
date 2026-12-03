import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Ip,
  Post,
  Req,
  Res,
  UnauthorizedException,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import type { Request, Response } from 'express';
import {
  AuthenticatedUser,
  CurrentUser,
} from '../../common/decorators/current-user.decorator';
import { Public } from '../../common/decorators/roles.decorator';
import {
  REFRESH_COOKIE_NAME,
  clearAuthCookies,
  parseCookies,
  setAuthCookies,
} from '../../common/utilities/cookie.util';
import { AuthService } from './auth.service';
import { LoginDto } from './dto/login.dto';
import { LogoutDto, RefreshTokenDto } from './dto/refresh.dto';
import { RegisterDto } from './dto/register.dto';

@ApiTags('Auth')
@Controller('auth')
export class AuthController {
  constructor(private readonly authService: AuthService) {}

  @Public()
  @Post('register')
  @Throttle({
    default: {
      limit: () => Number(process.env.THROTTLE_AUTH_REGISTER_LIMIT || 10),
      ttl: () => Number(process.env.THROTTLE_AUTH_REGISTER_TTL_MS || 60000),
    },
  })
  @ApiOperation({ summary: 'Register a new user using email or phone' })
  async register(
    @Body() dto: RegisterDto,
    @Ip() ip: string,
    @Res({ passthrough: true }) res: Response,
  ) {
    const result = await this.authService.register(dto, ip);
    setAuthCookies(res, result.accessToken, result.refreshToken);
    return result;
  }

  @Public()
  @Post('login')
  @HttpCode(HttpStatus.OK)
  @Throttle({
    default: {
      limit: () => Number(process.env.THROTTLE_AUTH_LOGIN_LIMIT || 10),
      ttl: () => Number(process.env.THROTTLE_AUTH_LOGIN_TTL_MS || 60000),
    },
  })
  @ApiOperation({ summary: 'Authenticate with email/phone and password' })
  async login(
    @Body() dto: LoginDto,
    @Ip() ip: string,
    @Res({ passthrough: true }) res: Response,
  ) {
    const result = await this.authService.login(dto, ip);
    setAuthCookies(res, result.accessToken, result.refreshToken);
    return result;
  }

  @Public()
  @Post('refresh')
  @HttpCode(HttpStatus.OK)
  @Throttle({
    default: {
      limit: () => Number(process.env.THROTTLE_AUTH_REFRESH_LIMIT || 30),
      ttl: () => Number(process.env.THROTTLE_AUTH_REFRESH_TTL_MS || 60000),
    },
  })
  @ApiOperation({ summary: 'Rotate refresh token and issue new token pair' })
  async refresh(
    @Body() dto: RefreshTokenDto,
    @Ip() ip: string,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    const cookieRefresh = parseCookies(req.headers.cookie)[REFRESH_COOKIE_NAME];
    const effectiveRefresh = dto.refreshToken || cookieRefresh;
    if (!effectiveRefresh) {
      throw new UnauthorizedException('Refresh token is required');
    }
    const result = await this.authService.refresh(
      { refreshToken: effectiveRefresh },
      ip,
    );
    setAuthCookies(res, result.accessToken, result.refreshToken);
    return result;
  }

  @ApiBearerAuth()
  @Post('logout')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Revoke current or all device refresh tokens' })
  async logout(
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: LogoutDto,
    @Ip() ip: string,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    const cookieRefresh = parseCookies(req.headers.cookie)[REFRESH_COOKIE_NAME];
    const effectiveDto: LogoutDto = {
      ...dto,
      refreshToken: dto.refreshToken || cookieRefresh,
    };
    const result = await this.authService.logout(user.id, effectiveDto, ip);
    clearAuthCookies(res);
    return result;
  }

  @ApiBearerAuth()
  @Get('me')
  @ApiOperation({ summary: 'Get current authenticated user profile' })
  me(@CurrentUser() user: AuthenticatedUser) {
    return this.authService.getProfile(user.id);
  }
}
