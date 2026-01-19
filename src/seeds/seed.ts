import * as bcrypt from 'bcrypt';
import 'dotenv/config';
import { AppDataSource } from '../config/typeorm.datasource';
import { User } from '../users/user.entity';
import { Article } from '../articles/article.entity';

async function seed() {
  await AppDataSource.initialize();

  const userRepo = AppDataSource.getRepository(User);
  const articleRepo = AppDataSource.getRepository(Article);

  const existingUsers = await userRepo.count();
  if (existingUsers > 0) {
    console.log('Database already seeded');
    await AppDataSource.destroy();
    return;
  }

  const passwordHash = await bcrypt.hash('password123', 10);
  const user = userRepo.create({
    email: 'admin@test.com',
    password: passwordHash,
  });
  await userRepo.save(user);

  const articles = articleRepo.create([
    {
      title: 'Hello World',
      body: 'This is the first article',
      isPublished: true,
      author: user,
    },
    {
      title: 'Second Article',
      body: 'More content here',
      isPublished: false,
      author: user,
    },
  ]);
  await articleRepo.save(articles);

  console.log('Seeding completed 🌱');
  await AppDataSource.destroy();
}

seed().catch((err) => {
  console.error(err);
  process.exit(1);
});
