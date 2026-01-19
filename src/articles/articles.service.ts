import {
  ForbiddenException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { CACHE_MANAGER } from '@nestjs/cache-manager';
import type { Cache } from 'cache-manager';
import { InjectRedis } from '@nestjs-modules/ioredis';
import Redis from 'ioredis';

import { Article } from './article.entity';
import { CreateArticleDto } from './dto/create-article.dto';
import { UpdateArticleDto } from './dto/update-article.dto';
import { PaginationDto } from './dto/pagination.dto';
import { User } from '../users/user.entity';

export interface IProcessedArticle {
  id: number;
  title: string;
  body: string;
  isPublished: boolean;
  createdAt: Date;
  updatedAt: Date;
  userId: number;
}

export interface IFindAllReturnProps {
  data: IProcessedArticle[];
  meta: {
    total: number;
    page: number;
    limit: number;
    totalPages: number;
  };
}

@Injectable()
export class ArticlesService {
  private readonly cacheTtl = 60; // 60 seconds

  constructor(
    @InjectRepository(Article)
    private readonly articlesRepo: Repository<Article>,
    @Inject(CACHE_MANAGER) private readonly cacheManager: Cache,
    @InjectRedis() private redis: Redis, // Direct Redis for pattern operations
  ) {}

  private createArticleRedisKey(articleId: number) {
    return `article:${articleId}`;
  }

  private async cacheArticle(article: IProcessedArticle): Promise<void> {
    const key = this.createArticleRedisKey(article.id);

    await this.cacheManager.set<IProcessedArticle>(
      key,
      {
        id: article.id,
        title: article.title,
        body: article.body,
        isPublished: article.isPublished,
        createdAt: article.createdAt,
        updatedAt: article.updatedAt,
        userId: article.userId,
      },
      this.cacheTtl,
    );
  }

  private async invalidateArticleCache(id: number): Promise<void> {
    const cacheKey = this.createArticleRedisKey(id);
    await this.cacheManager.del(cacheKey);
  }

  private async invalidateListCaches(): Promise<void> {
    const pattern = 'articles:page:*';
    const keys = await this.redis.keys(pattern);

    if (keys.length > 0) {
      // Use cacheManager to delete (maintains consistency)
      const deletePromises = keys.map((key) => this.cacheManager.del(key));
      await Promise.all(deletePromises);
    }
  }

  private sanitizeArticle(a: Article) {
    return {
      id: a.id,
      title: a.title,
      body: a.body,
      isPublished: a.isPublished,
      createdAt: a.createdAt,
      updatedAt: a.updatedAt,
      userId: a.author.id,
    };
  }

  async findOne(id: number): Promise<IProcessedArticle> {
    const cacheKey = this.createArticleRedisKey(id);

    // looking for cache
    const cachedArticle =
      await this.cacheManager.get<IProcessedArticle>(cacheKey);
    if (cachedArticle) return cachedArticle;

    // looking in database
    const article = await this.articlesRepo.findOne({
      where: { id },
      relations: ['author'],
    });

    if (!article) {
      throw new NotFoundException('Article not found');
    }

    // returning result and adding to cache
    const result = this.sanitizeArticle(article);
    await this.cacheArticle(result);
    return result;
  }

  async findAll(pagination: PaginationDto): Promise<IFindAllReturnProps> {
    const page = pagination.page ?? 1;
    const limit = pagination.limit ?? 10;
    const skip = (page - 1) * limit;
    const where = pagination.userId
      ? { author: { id: pagination.userId } }
      : null;
    const cacheKey = `articles:page=${page}:limit=${limit}${where ? `:userId=${where.author.id}` : ''}`;

    // looking for cache
    const cached = await this.cacheManager.get<IFindAllReturnProps>(cacheKey);
    if (cached) return cached;

    const [articles, total] = await this.articlesRepo.findAndCount({
      ...(where ? { where } : {}),
      order: { createdAt: 'DESC' },
      skip,
      take: limit,
      relations: ['author'],
    });

    // returning result and adding to cache
    const result: IFindAllReturnProps = {
      data: articles.map(this.sanitizeArticle),
      meta: {
        total,
        page,
        limit,
        totalPages: Math.ceil(total / limit),
      },
    };

    await this.cacheManager.set(cacheKey, result, this.cacheTtl);

    return result;
  }

  async create(dto: CreateArticleDto, user: User): Promise<IProcessedArticle> {
    const article = this.articlesRepo.create({
      title: dto.title.trim(),
      body: dto.body.trim(),
      isPublished: dto.isPublished,
      author: user,
    });

    // saving an article
    const saved = await this.articlesRepo.save(article);
    // invalidating cache
    await this.invalidateListCaches();
    return this.sanitizeArticle(saved);
  }

  async update(
    id: number,
    dto: UpdateArticleDto,
    user: User,
  ): Promise<Article> {
    const article = await this.articlesRepo.findOne({
      where: { id },
      relations: ['author'],
    });

    if (!article) {
      throw new NotFoundException('Article not found');
    }

    if (article.author.id !== user.id) {
      throw new ForbiddenException('You are not the author of this article');
    }

    Object.assign(article, dto);

    const updated = await this.articlesRepo.save(article);

    // Invalidate cache for this article and lists
    await this.invalidateArticleCache(id);
    await this.invalidateListCaches();
    return updated;
  }

  async remove(id: number, user: User): Promise<void> {
    const article = await this.articlesRepo.findOne({
      where: { id },
      relations: ['author'],
    });

    if (!article) {
      throw new NotFoundException('Article not found');
    }

    if (article.author.id !== user.id) {
      throw new ForbiddenException('You are not the author of this article');
    }

    await this.articlesRepo.remove(article);

    // Invalidate cache
    await this.invalidateArticleCache(id);
    await this.invalidateListCaches();
  }
}
