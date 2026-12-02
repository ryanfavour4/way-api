import {
  Controller,
  Get,
  Post,
  Put,
  Patch,
  Delete,
  Body,
  Param,
  ParseIntPipe,
  UseGuards,
  Req,
} from '@nestjs/common';
import { StoreOperatingHoursService } from './store_operating_hours.service';
import { CreateStoreOperatingHourDto } from './dto/create-store_operating_hour.dto';
import { UpdateStoreOperatingHourDto } from './dto/update-store_operating_hour.dto';
import { SetStoreOperatingHoursDto } from './dto/set-store_operating_hours.dto';
import { JwtAuthGuard } from 'src/auth/guard/auth.guard';
import { RolesGuard } from 'src/auth/guard/roles.guard';
import { Roles } from 'src/auth/decorator/roles.decorator';
import { User, UserRole } from 'src/users/entities/users.entity';

@Controller('store-operating-hours')
export class StoreOperatingHoursController {
  constructor(
    private readonly storeOperatingHoursService: StoreOperatingHoursService,
  ) {}

  /**
   * Merchant / Admin: Create or update operating hours for a specific day
   */
  @Post()
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(UserRole.MERCHANT, UserRole.ADMIN)
  async create(
    @Req() req: { user: User },
    @Body() dto: CreateStoreOperatingHourDto,
  ) {
    return this.storeOperatingHoursService.createOrUpdate(req.user, dto);
  }

  /**
   * Merchant / Admin: Set or replace the entire weekly schedule for a store
   */
  @Put('store/:storeId')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(UserRole.MERCHANT, UserRole.ADMIN)
  async setWeeklySchedule(
    @Param('storeId', ParseIntPipe) storeId: number,
    @Req() req: { user: User },
    @Body() dto: SetStoreOperatingHoursDto,
  ) {
    return this.storeOperatingHoursService.setWeeklySchedule(
      storeId,
      req.user,
      dto,
    );
  }

  /**
   * Public: Get all operating hours for a store (sorted Monday through Sunday)
   */
  @Get('store/:storeId')
  async getStoreHours(@Param('storeId', ParseIntPipe) storeId: number) {
    return this.storeOperatingHoursService.getStoreHours(storeId);
  }

  /**
   * Public: Check whether a store is currently open right now
   */
  @Get('store/:storeId/is-open')
  async isStoreOpen(@Param('storeId', ParseIntPipe) storeId: number) {
    return this.storeOperatingHoursService.isStoreOpen(storeId);
  }

  /**
   * Public: Check store operating status alias
   */
  @Get('store/:storeId/status')
  async getStoreStatus(@Param('storeId', ParseIntPipe) storeId: number) {
    return this.storeOperatingHoursService.isStoreOpen(storeId);
  }

  /**
   * Public: Get single operating hour by ID
   */
  @Get(':id')
  async findOne(@Param('id', ParseIntPipe) id: number) {
    return this.storeOperatingHoursService.findOne(id);
  }

  /**
   * Merchant / Admin: Update an existing operating hour by ID
   */
  @Patch(':id')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(UserRole.MERCHANT, UserRole.ADMIN)
  async update(
    @Param('id', ParseIntPipe) id: number,
    @Req() req: { user: User },
    @Body() dto: UpdateStoreOperatingHourDto,
  ) {
    return this.storeOperatingHoursService.update(id, req.user, dto);
  }

  /**
   * Merchant / Admin: Remove an operating hour by ID
   */
  @Delete(':id')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(UserRole.MERCHANT, UserRole.ADMIN)
  async remove(
    @Param('id', ParseIntPipe) id: number,
    @Req() req: { user: User },
  ) {
    return this.storeOperatingHoursService.remove(id, req.user);
  }
}
