// pipes/not-empty-update.pipe.ts
import { PipeTransform, Injectable, BadRequestException } from '@nestjs/common';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { UpdateArticleDto } from '../../articles/dto/update-article.dto';

@Injectable()
export class NotEmptyUpdatePipe implements PipeTransform {
  async transform(value: Record<string, unknown>) {
    // Check if ALL fields are undefined/null/empty
    const hasAnyValue = Object.values(value).some(
      (v) => v !== undefined && v !== null && v !== '',
    );

    if (!hasAnyValue) {
      throw new BadRequestException(
        'Update request must contain at least one field to update',
      );
    }

    // Validate the DTO normally
    const dto = plainToInstance(UpdateArticleDto, value);
    const errors = await validate(dto);

    if (errors.length > 0) {
      throw new BadRequestException(errors);
    }

    // Remove empty strings if they were sent
    const cleaned = { ...value };
    if (cleaned.title === '') delete cleaned.title;
    if (cleaned.body === '') delete cleaned.body;

    return cleaned;
  }
}
