import {
  Controller,
  Get,
  ServiceUnavailableException,
} from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { SkipThrottle } from '@nestjs/throttler';
import { Public } from '../../common/decorators/roles.decorator';
import { PrismaService } from '../../database/prisma.service';

@ApiTags('Health')
@SkipThrottle()
@Controller('health')
export class HealthController {
  constructor(private readonly prisma: PrismaService) {}

  @Public()
  @Get('live')
  @ApiOperation({ summary: 'Process liveness probe (no external dependency check)' })
  liveness() {
    return {
      status: 'ok',
      probe: 'liveness',
      timestamp: new Date().toISOString(),
    };
  }

  @Public()
  @Get('ready')
  @ApiOperation({ summary: 'Readiness probe (verifies PostgreSQL connectivity)' })
  async readiness() {
    try {
      await this.prisma.$queryRaw`SELECT 1`;
      return {
        status: 'ok',
        probe: 'readiness',
        database: 'connected',
        timestamp: new Date().toISOString(),
      };
    } catch {
      throw new ServiceUnavailableException({
        status: 'error',
        probe: 'readiness',
        database: 'disconnected',
        timestamp: new Date().toISOString(),
      });
    }
  }

  @Public()
  @Get()
  @ApiOperation({ summary: 'API & database readiness check (backward-compatible alias)' })
  check() {
    return this.readiness();
  }
}
