import { IsString, IsBoolean, IsNotEmpty, IsOptional } from 'class-validator';

export class CreateArticleDto {
  @IsString()
  @IsNotEmpty()
  title: string;

  @IsNotEmpty()
  @IsString()
  body: string;

  @IsBoolean()
  @IsOptional()
  isPublished?: boolean;
}
