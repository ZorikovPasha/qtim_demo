import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  ParseIntPipe,
  Post,
  Put,
  Query,
  UseGuards,
  UsePipes,
  ValidationPipe,
} from '@nestjs/common';
import { ArticlesService } from './articles.service';
import { CreateArticleDto } from './dto/create-article.dto';
import { UpdateArticleDto } from './dto/update-article.dto';
import { PaginationDto } from './dto/pagination.dto';
import { JwtAuthGuard } from '../common/guards/jwt-auth.guard';
import { User as UserDecorator } from '../common/decorators/user.decorator';
import { User } from '../users/user.entity';
import { NotEmptyUpdatePipe } from 'src/common/pipes/not-empty-update.pipe';

@Controller('articles')
export class ArticlesController {
  constructor(private readonly articlesService: ArticlesService) {}

  // find many articles
  @UsePipes(new ValidationPipe({ transform: true }))
  @Get()
  findAll(@Query() pagination: PaginationDto) {
    return this.articlesService.findAll(pagination);
  }

  // find one article
  @Get(':id')
  findOne(@Param('id', ParseIntPipe) id: number) {
    return this.articlesService.findOne(id);
  }

  @UseGuards(JwtAuthGuard)
  @Post()
  create(@Body() dto: CreateArticleDto, @UserDecorator() user: User) {
    return this.articlesService.create(dto, user);
  }

  // update one article
  @UseGuards(JwtAuthGuard)
  @Put(':id')
  update(
    @Param('id', ParseIntPipe) id: number,
    @Body(NotEmptyUpdatePipe) dto: UpdateArticleDto,
    @UserDecorator() user: User,
  ) {
    return this.articlesService.update(id, dto, user);
  }

  // delete one article
  @UseGuards(JwtAuthGuard)
  @Delete(':id')
  remove(@Param('id', ParseIntPipe) id: number, @UserDecorator() user: User) {
    return this.articlesService.remove(id, user);
  }
}
