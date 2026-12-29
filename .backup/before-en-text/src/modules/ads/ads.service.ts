import type { PrismaService } from '../../database/prisma.service';
import { BadRequestException, NotFoundException } from '../../common/exceptions/http.exception';
import type { CreateAdDto, UpdateAdDto } from './dto/ads.dto';

export class AdsService {
  constructor(private readonly prisma: PrismaService) {}

  /** One random ad that is running now, or null. Subscribers never get one. */
  async pickAd(isPro: boolean) {
    if (isPro) return null;

    const now = new Date();
    const running = await this.prisma.ad.findMany({
      where: {
        isActive: true,
        AND: [
          { OR: [{ startsAt: null }, { startsAt: { lte: now } }] },
          { OR: [{ endsAt: null }, { endsAt: { gt: now } }] },
        ],
      },
      select: { id: true, title: true, description: true, imageUrl: true, targetUrl: true },
    });

    return running[Math.floor(Math.random() * running.length)] ?? null;
  }

  list() {
    return this.prisma.ad.findMany({ orderBy: { createdAt: 'desc' } });
  }

  create(dto: CreateAdDto) {
    this.assertPeriod(dto.startsAt, dto.endsAt);
    return this.prisma.ad.create({ data: dto });
  }

  async update(id: string, dto: UpdateAdDto) {
    const current = await this.findOrThrow(id);
    this.assertPeriod(
      dto.startsAt === undefined ? current.startsAt : dto.startsAt,
      dto.endsAt === undefined ? current.endsAt : dto.endsAt,
    );
    return this.prisma.ad.update({ where: { id }, data: dto });
  }

  async remove(id: string) {
    await this.findOrThrow(id);
    await this.prisma.ad.delete({ where: { id } });
    return { id };
  }

  private async findOrThrow(id: string) {
    const ad = await this.prisma.ad.findUnique({ where: { id } });
    if (!ad) throw new NotFoundException('Ad not found');
    return ad;
  }

  private assertPeriod(startsAt?: Date | null, endsAt?: Date | null) {
    if (startsAt && endsAt && endsAt <= startsAt) {
      throw new BadRequestException('endsAt must be after startsAt');
    }
  }
}
