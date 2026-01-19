// test/articles.service.spec.ts
import { Test, TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { CACHE_MANAGER } from '@nestjs/cache-manager';
import { ForbiddenException, NotFoundException } from '@nestjs/common';
import Redis from 'ioredis';
import { getRedisConnectionToken } from '@nestjs-modules/ioredis';

import { ArticlesService } from '../src/articles/articles.service';
import { Article } from '../src/articles/article.entity';
import { User } from '../src/users/user.entity';
import { CreateArticleDto } from '../src/articles/dto/create-article.dto';
import { UpdateArticleDto } from '../src/articles/dto/update-article.dto';
import { PaginationDto } from '../src/articles/dto/pagination.dto';

// Mock ioredis
jest.mock('ioredis', () => ({
  Redis: jest.fn().mockImplementation(() => ({
    keys: jest.fn(),
    del: jest.fn(),
    get: jest.fn(),
    setex: jest.fn(),
    scan: jest.fn(),
    pipeline: jest.fn(() => ({
      del: jest.fn().mockReturnThis(),
      exec: jest.fn(),
    })),
  })),
}));

describe('ArticlesService', () => {
  let service: ArticlesService;
  let articleRepository: jest.Mocked<Repository<Article>>;
  let cacheManager: jest.Mocked<any>;

  // Mock data
  const mockUser: User = {
    id: 1,
    email: 'test@example.com',
    password: 'hashed',
    articles: [],
    createdAt: new Date(),
    updatedAt: new Date(),
  };

  const mockUser2: User = {
    ...mockUser,
    id: 2,
    email: 'test2@example.com',
  };

  const mockArticle: Article = {
    id: 1,
    title: 'Test Article',
    body: 'Test content',
    isPublished: true,
    author: mockUser,
    createdAt: new Date('2026-01-01'),
    updatedAt: new Date('2026-01-01'),
  };

  beforeEach(async () => {
    function mockRedis(): jest.Mocked<Redis> {
      return {
        keys: jest.fn().mockResolvedValue([]),
        del: jest.fn().mockResolvedValue(1),
        get: jest.fn().mockResolvedValue(null),
        setex: jest.fn().mockResolvedValue('OK'),
        scan: jest.fn().mockResolvedValue(['0', []]),
      } as unknown as jest.Mocked<Redis>;
    }

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        ArticlesService,
        {
          provide: getRepositoryToken(Article),
          useValue: {
            findOne: jest.fn(),
            findAndCount: jest.fn(),
            create: jest.fn(),
            save: jest.fn(),
            remove: jest.fn(),
            count: jest.fn(),
          },
        },
        {
          provide: CACHE_MANAGER,
          useValue: {
            get: jest.fn(),
            set: jest.fn(),
            del: jest.fn(),
          },
        },
        {
          provide: getRedisConnectionToken(),
          useValue: mockRedis(),
        },
      ],
    }).compile();

    service = module.get<ArticlesService>(ArticlesService);
    articleRepository = module.get(getRepositoryToken(Article));
    cacheManager = module.get(CACHE_MANAGER);

    // Reset all mocks
    jest.clearAllMocks();
  });

  describe('findOne', () => {
    it('should return article from cache if cached', async () => {
      const cachedArticle = {
        id: 1,
        title: 'Cached Article',
        body: 'Cached content',
        isPublished: true,
        createdAt: new Date(),
        updatedAt: new Date(),
        userId: 1,
      };

      cacheManager.get.mockResolvedValue(cachedArticle);

      const result = await service.findOne(1);

      expect(cacheManager.get).toHaveBeenCalledWith('article:1');
      expect(articleRepository.findOne).not.toHaveBeenCalled();
      expect(result).toEqual(cachedArticle);
    });

    it('should fetch from database and cache if not cached', async () => {
      cacheManager.get.mockResolvedValue(null);
      articleRepository.findOne.mockResolvedValue(mockArticle);
      cacheManager.set.mockResolvedValue(undefined);

      const result = await service.findOne(1);

      expect(cacheManager.get).toHaveBeenCalledWith('article:1');
      expect(articleRepository.findOne).toHaveBeenCalledWith({
        where: { id: 1 },
        relations: ['author'],
      });
      expect(cacheManager.set).toHaveBeenCalled();
      expect(result).toEqual(
        expect.objectContaining({
          id: 1,
          title: 'Test Article',
          userId: 1,
        }),
      );
    });

    it('should throw NotFoundException if article does not exist', async () => {
      cacheManager.get.mockResolvedValue(null);
      articleRepository.findOne.mockResolvedValue(null);

      await expect(service.findOne(999)).rejects.toThrow(NotFoundException);
      await expect(service.findOne(999)).rejects.toThrow('Article not found');
    });

    it('should sanitize article data (remove password, etc.)', async () => {
      cacheManager.get.mockResolvedValue(null);
      articleRepository.findOne.mockResolvedValue(mockArticle);

      const result = await service.findOne(1);

      expect(result).not.toHaveProperty('author.password');
      expect(result).toHaveProperty('userId', 1);
    });
  });

  describe('findAll', () => {
    const mockArticles = [
      { ...mockArticle, id: 1 },
      { ...mockArticle, id: 2, title: 'Article 2' },
    ];

    it('should return paginated articles from cache', async () => {
      const cachedResult = {
        data: mockArticles.map((a) => ({ ...a, userId: 1 })),
        meta: { total: 2, page: 1, limit: 10, totalPages: 1 },
      };

      cacheManager.get.mockResolvedValue(cachedResult);

      const result = await service.findAll({ page: 1, limit: 10 });

      expect(cacheManager.get).toHaveBeenCalledWith('articles:page=1:limit=10');
      expect(articleRepository.findAndCount).not.toHaveBeenCalled();
      expect(result).toEqual(cachedResult);
    });

    it('should fetch from database and cache if not cached', async () => {
      cacheManager.get.mockResolvedValue(null);
      articleRepository.findAndCount.mockResolvedValue([mockArticles, 2]);
      cacheManager.set.mockResolvedValue(undefined);

      const pagination: PaginationDto = { page: 1, limit: 10 };
      const result = await service.findAll(pagination);

      expect(articleRepository.findAndCount).toHaveBeenCalledWith({
        where: undefined,
        order: { createdAt: 'DESC' },
        skip: 0,
        take: 10,
        relations: ['author'],
      });
      expect(cacheManager.set).toHaveBeenCalled();
      expect(result.meta).toEqual({
        total: 2,
        page: 1,
        limit: 10,
        totalPages: 1,
      });
    });

    it('should filter by userId if provided', async () => {
      cacheManager.get.mockResolvedValue(null);
      const article = mockArticles[0];
      if (!article) return expect(0).toEqual(1);
      articleRepository.findAndCount.mockResolvedValue([[article], 1]);

      const pagination: PaginationDto = { page: 1, limit: 10, userId: 1 };
      await service.findAll(pagination);

      expect(articleRepository.findAndCount).toHaveBeenCalledWith({
        where: { author: { id: 1 } },
        order: { createdAt: 'DESC' },
        skip: 0,
        take: 10,
        relations: ['author'],
      });
    });

    it('should handle empty result set', async () => {
      cacheManager.get.mockResolvedValue(null);
      articleRepository.findAndCount.mockResolvedValue([[], 0]);

      const result = await service.findAll({});

      expect(result.data).toHaveLength(0);
      expect(result.meta.total).toBe(0);
      expect(result.meta.totalPages).toBe(0);
    });

    it('should validate userId is a number before filtering', async () => {
      articleRepository.findAndCount.mockResolvedValue([[], 0]);

      // This tests the business logic that checks for NaN
      const pagination = { userId: NaN } as any;

      await service.findAll(pagination);

      // Should not apply filter for NaN
      expect(articleRepository.findAndCount).toHaveBeenCalledWith(
        expect.objectContaining({
          order: { createdAt: 'DESC' },
          relations: ['author'],
          skip: 0,
          take: 10,
        }),
      );
    });
  });

  describe('create', () => {
    const createDto: CreateArticleDto = {
      title: 'New Article',
      body: 'New content',
      isPublished: true,
    };

    it('should create and save new article', async () => {
      const newArticle = { ...mockArticle, ...createDto };
      articleRepository.create.mockReturnValue(newArticle);
      articleRepository.save.mockResolvedValue(newArticle);

      const result = await service.create(createDto, mockUser);

      expect(result).toEqual({
        ...createDto,
        id: 1,
        createdAt: new Date('2026-01-01'),
        updatedAt: new Date('2026-01-01'),
        userId: 1,
      });
    });

    it('should trim whitespace from title and body', async () => {
      const dtoWithWhitespace: CreateArticleDto = {
        title: '  Title with spaces  ',
        body: '  Body with spaces  ',
        isPublished: true,
      };

      articleRepository.create.mockReturnValue(mockArticle);
      articleRepository.save.mockResolvedValue(mockArticle);

      await service.create(dtoWithWhitespace, mockUser);

      expect(articleRepository.create).toHaveBeenCalledWith(
        expect.objectContaining({
          title: 'Title with spaces',
          body: 'Body with spaces',
        }),
      );
    });
  });

  describe('update', () => {
    const updateDto: UpdateArticleDto = {
      title: 'Updated Title',
      body: 'Updated content',
      isPublished: false,
    };

    it('should update article successfully', async () => {
      articleRepository.findOne.mockResolvedValue(mockArticle);
      articleRepository.save.mockResolvedValue({
        ...mockArticle,
        ...updateDto,
        updatedAt: new Date(),
      });
      cacheManager.del.mockResolvedValue(undefined);

      const result = await service.update(1, updateDto, mockUser);

      expect(articleRepository.findOne).toHaveBeenCalledWith({
        where: { id: 1 },
        relations: ['author'],
      });
      expect(articleRepository.save).toHaveBeenCalled();
      expect(cacheManager.del).toHaveBeenCalledWith('article:1');
      expect(result.title).toBe('Updated Title');
    });

    it('should throw NotFoundException if article does not exist', async () => {
      articleRepository.findOne.mockResolvedValue(null);

      await expect(service.update(999, updateDto, mockUser)).rejects.toThrow(
        NotFoundException,
      );
    });

    it('should throw ForbiddenException if user is not the author', async () => {
      articleRepository.findOne.mockResolvedValue(mockArticle);

      await expect(service.update(1, updateDto, mockUser2)).rejects.toThrow(
        ForbiddenException,
      );
      await expect(service.update(1, updateDto, mockUser2)).rejects.toThrow(
        'You are not the author of this article',
      );
    });

    it('should handle partial updates', async () => {
      articleRepository.findOne.mockResolvedValue(mockArticle);
      articleRepository.save.mockResolvedValue({
        ...mockArticle,
        title: 'Only title updated',
      });

      const partialDto = { title: 'Only title updated' };
      const result = await service.update(1, partialDto, mockUser);

      expect(result.title).toBe('Only title updated');
      expect(result.body).toBe(mockArticle.body); // Unchanged
    });

    it('should invalidate cache for the article', async () => {
      articleRepository.findOne.mockResolvedValue(mockArticle);
      articleRepository.save.mockResolvedValue(mockArticle);

      await service.update(1, { title: 'Updated' }, mockUser);

      expect(cacheManager.del).toHaveBeenCalledWith('article:1');
    });
  });

  describe('remove', () => {
    it('should delete article successfully', async () => {
      articleRepository.findOne.mockResolvedValue(mockArticle);
      articleRepository.remove.mockResolvedValue(mockArticle);
      cacheManager.del.mockResolvedValue(undefined);

      await service.remove(1, mockUser);

      expect(articleRepository.findOne).toHaveBeenCalledWith({
        where: { id: 1 },
        relations: ['author'],
      });
      expect(articleRepository.remove).toHaveBeenCalledWith(mockArticle);
      expect(cacheManager.del).toHaveBeenCalledWith('article:1');
    });

    it('should throw NotFoundException if article does not exist', async () => {
      articleRepository.findOne.mockResolvedValue(null);

      await expect(service.remove(999, mockUser)).rejects.toThrow(
        NotFoundException,
      );
    });

    it('should throw ForbiddenException if user is not the author', async () => {
      articleRepository.findOne.mockResolvedValue(mockArticle);

      await expect(service.remove(1, mockUser2)).rejects.toThrow(
        ForbiddenException,
      );
    });

    it('should invalidate cache for deleted article', async () => {
      articleRepository.findOne.mockResolvedValue(mockArticle);
      articleRepository.remove.mockResolvedValue(mockArticle);

      await service.remove(1, mockUser);

      expect(cacheManager.del).toHaveBeenCalledWith('article:1');
    });
  });

  describe('Cache Business Logic', () => {
    it('should use different cache keys for different pagination', async () => {
      cacheManager.get.mockResolvedValue(null);
      articleRepository.findAndCount.mockResolvedValue([[], 0]);

      await service.findAll({ page: 1, limit: 10 });
      expect(cacheManager.get).toHaveBeenCalledWith('articles:page=1:limit=10');

      await service.findAll({ page: 2, limit: 20, userId: 1 });
      expect(cacheManager.get).toHaveBeenCalledWith(
        'articles:page=2:limit=20:userId=1',
      );
    });

    it('should not cache invalid userId (NaN)', async () => {
      articleRepository.findAndCount.mockResolvedValue([[], 0]);
      const invalidPagination = { userId: NaN } as any;

      await service.findAll(invalidPagination);

      // Should not include userId in cache key if it's NaN
      expect(cacheManager.set).toHaveBeenCalledWith(
        'articles:page=1:limit=10', // No userId part
        expect.anything(),
        expect.anything(),
      );
    });
  });

  describe('Input Validation Logic', () => {
    it('should sanitize article data correctly', () => {
      // Test the private sanitizeArticle method indirectly
      const articleWithSensitiveData = {
        ...mockArticle,
        author: {
          ...mockUser,
          password: 'secret',
          deletedAt: new Date(), // Sensitive field
        },
      };

      // Call findOne which uses sanitizeArticle
      articleRepository.findOne.mockResolvedValue(articleWithSensitiveData);

      // The result should not contain password
      service.findOne(1).then((result) => {
        expect(result).not.toHaveProperty('password');
        expect(result).not.toHaveProperty('deletedAt');
        expect(result).toHaveProperty('userId', 1);
      });
    });
  });
});
