import { HttpException, HttpStatus, Injectable, UnauthorizedException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import * as bcrypt from 'bcryptjs';
import { PrismaService } from '../prisma/prisma.module';

const MAX_FAILS = 8;
const WINDOW_MS = 15 * 60 * 1000;

@Injectable()
export class AuthService {
  private fails = new Map<string, { n: number; resetAt: number }>();
  constructor(private prisma: PrismaService, private jwt: JwtService) {}

  private assertNotLocked(key: string) {
    const f = this.fails.get(key);
    if (f && Date.now() > f.resetAt) this.fails.delete(key);
    else if (f && f.n >= MAX_FAILS) throw new HttpException('Too many attempts', HttpStatus.TOO_MANY_REQUESTS);
  }
  private recordFail(key: string) {
    const now = Date.now();
    if (this.fails.size > 5000) for (const [k, v] of this.fails) if (now > v.resetAt) this.fails.delete(k);
    const f = this.fails.get(key);
    if (!f || now > f.resetAt) this.fails.set(key, { n: 1, resetAt: now + WINDOW_MS });
    else f.n++;
  }

  async login(email: string, password: string) {
    const key = email.toLowerCase();
    this.assertNotLocked(key);
    const user = await this.prisma.user.findUnique({ where: { email: key } });
    if (!user || !(await bcrypt.compare(password, user.passwordHash))) {
      this.recordFail(key);
      throw new UnauthorizedException('Invalid credentials');
    }
    this.fails.delete(key);
    const accessToken = await this.jwt.signAsync({ sub: user.id, role: user.role });
    return { accessToken, user: { id: user.id, name: user.name, role: user.role } };
  }
}
