import {
  Controller,
  Post,
  Patch,
  Delete,
  Get,
  Param,
  Body,
  UseGuards,
  Query,
  UseInterceptors,
  UploadedFile,
} from '@nestjs/common';
import { MenusService } from './menus.service';
import { CreateMenuDto, CreateDishDto, UpdateDishDto } from './dto/menus.dto';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { Roles } from '../auth/decorators/roles.decorator';
import { ClosedInDemo } from '../demo/closed-in-demo';
import { DemoDishGuard } from '../demo/demo-dish.guard';
import { FileInterceptor } from '@nestjs/platform-express';
import { ConfigService } from '@nestjs/config';
import { memoryStorage } from 'multer';
import { MAX_IMAGE_BYTES, saveImage } from './image-upload';

@Controller('menus')
export class MenusController {
  constructor(
    private readonly menusService: MenusService,
    private readonly config: ConfigService,
  ) {}

  @Post()
  @ClosedInDemo()
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('Admin')
  async createMenu(@Body() dto: CreateMenuDto) {
    return this.menusService.createMenu(dto);
  }

  @Post(':menuId/dishes')
  @ClosedInDemo()
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('Admin')
  async addDish(@Param('menuId') menuId: string, @Body() dto: CreateDishDto) {
    return this.menusService.addDish(menuId, dto);
  }

  @Patch('dishes/:dishId')
  @UseGuards(JwtAuthGuard, RolesGuard, DemoDishGuard)
  @Roles('Admin', 'KitchenStaff')
  async editDish(@Param('dishId') dishId: string, @Body() dto: UpdateDishDto) {
    return this.menusService.editDish(dishId, dto);
  }

  @Delete('dishes/:dishId')
  @ClosedInDemo()
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('Admin')
  async deleteDish(@Param('dishId') dishId: string) {
    return this.menusService.deleteDish(dishId);
  }

  @Post(':menuId/publish')
  @ClosedInDemo()
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('Admin')
  async publishMenu(@Param('menuId') menuId: string) {
    return this.menusService.publishMenu(menuId);
  }

  @Post(':menuId/unpublish')
  @ClosedInDemo()
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('Admin')
  async unpublishMenu(@Param('menuId') menuId: string) {
    return this.menusService.unpublishMenu(menuId);
  }

  @Patch('dishes/:dishId/sold-out')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('Admin', 'KitchenStaff')
  async markDishSoldOut(@Param('dishId') dishId: string) {
    return this.menusService.markDishSoldOut(dishId);
  }

  @Get('active')
  async getActiveMenu(@Query('tags') tags?: string): Promise<unknown> {
    const dietaryTags = tags ? tags.split(',') : undefined;
    return this.menusService.getActiveMenu(dietaryTags);
  }

  @Get()
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('Admin')
  async getAllMenus() {
    return this.menusService.getAllMenus();
  }

  @Patch(':menuId')
  @ClosedInDemo()
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('Admin')
  async updateMenu(
    @Param('menuId') menuId: string,
    @Body() dto: CreateMenuDto,
  ) {
    return this.menusService.updateMenu(menuId, dto);
  }

  @Delete(':menuId')
  @ClosedInDemo()
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('Admin')
  async deleteMenu(@Param('menuId') menuId: string) {
    return this.menusService.deleteMenu(menuId);
  }

  @Post('upload-image')
  @ClosedInDemo()
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('Admin')
  @UseInterceptors(
    FileInterceptor('image', {
      storage: memoryStorage(),
      limits: { fileSize: MAX_IMAGE_BYTES },
    }),
  )
  async uploadImage(@UploadedFile() file: Express.Multer.File) {
    if (!file) {
      return { imageUrl: null };
    }
    const filename = await saveImage(file.buffer);
    const origin = this.config.getOrThrow<string>('api.publicUrl');
    return { imageUrl: `${origin}/uploads/${filename}` };
  }
}
