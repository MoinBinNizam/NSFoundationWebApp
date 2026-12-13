import dotenv from 'dotenv';
import mongoose from 'mongoose';
import { connectDatabase } from '../config/db.js';
import { User } from '../models/User.js';
import { Member } from '../models/Member.js';
import { hashPassword } from '../utils/password.js';
import { UserRole, AccountantType, UserStatus } from '../types/models.js';

dotenv.config();

async function seed() {
  try {
    console.log('Connecting to database for seeding...');
    await connectDatabase();

    const usersToSeed = [
      {
        name: 'NS Foundation Super Admin',
        email: 'superadmin@nsfoundation.org',
        password: process.env.SEED_SUPER_ADMIN_PASSWORD || 'SuperAdmin@123456',
        phone: '+8801700000000',
        role: UserRole.SUPER_ADMIN,
        accountantType: null,
        status: UserStatus.ACTIVE,
      },
      {
        name: 'Moin Bin Nizam (Primary Admin & Accountant)',
        email: 'admin@nsfoundation.org',
        password: process.env.SEED_ADMIN_PASSWORD || 'Admin@123456',
        phone: '+8801700000001',
        role: UserRole.ADMIN,
        accountantType: AccountantType.PRIMARY,
        status: UserStatus.ACTIVE,
      },
      {
        name: 'Salah Uddin Shuvo (Member Demo)',
        email: 'member@nsfoundation.org',
        password: process.env.SEED_MEMBER_PASSWORD || 'Member@123456',
        phone: '+8801521213224',
        role: UserRole.MEMBER,
        accountantType: null,
        status: UserStatus.ACTIVE,
      },
      {
        name: 'Moin Bin Nizam (Primary Accountant)',
        email: 'accountant@nsfoundation.org',
        password: process.env.SEED_ACCOUNTANT_PASSWORD || 'Accountant@123456',
        phone: '+8801700000003',
        role: UserRole.ACCOUNTANT,
        accountantType: AccountantType.PRIMARY,
        status: UserStatus.ACTIVE,
      },
      {
        name: 'Samrat (Assistant Accountant)',
        email: 'assistant@nsfoundation.org',
        password: process.env.SEED_ASSISTANT_PASSWORD || 'Assistant@123456',
        phone: '+8801700000002',
        role: UserRole.ACCOUNTANT,
        accountantType: AccountantType.ASSISTANT,
        status: UserStatus.ACTIVE,
      },
      {
        name: 'Investment Moderator',
        email: 'investor@nsfoundation.org',
        password: process.env.SEED_INVESTOR_PASSWORD || 'Investor@123456',
        phone: '+8801700000004',
        role: UserRole.INVESTMENT_MANAGER,
        accountantType: null,
        status: UserStatus.ACTIVE,
      },
    ];

    for (const u of usersToSeed) {
      const passwordHash = await hashPassword(u.password);
      let linkedMemberId: mongoose.Types.ObjectId | undefined;
      if (u.role === UserRole.MEMBER) {
        const matchedMember =
          (await Member.findOne({ phone: u.phone }).select('_id').lean()) ||
          (await Member.findOne({ email: u.email }).select('_id').lean()) ||
          (await Member.findOne({ status: 'ACTIVE' }).sort({ memberId: 1 }).select('_id').lean());
        if (matchedMember) {
          linkedMemberId = matchedMember._id as mongoose.Types.ObjectId;
        }
      }
      const existing = await User.findOne({ email: u.email });
      if (existing) {
        existing.passwordHash = passwordHash;
        existing.name = u.name;
        existing.role = u.role;
        existing.accountantType = u.accountantType;
        existing.status = u.status;
        if (linkedMemberId && !existing.memberId) {
          existing.memberId = linkedMemberId;
        }
        await existing.save();
        console.log(`[UPDATED] User '${u.email}' password and details refreshed.${existing.memberId ? ` (linked memberId: ${existing.memberId})` : ''}`);
      } else {
        await User.create({
          name: u.name,
          email: u.email,
          phone: u.phone,
          passwordHash,
          role: u.role,
          accountantType: u.accountantType,
          status: u.status,
          ...(linkedMemberId ? { memberId: linkedMemberId } : {}),
        });
        console.log(`[CREATED] Seeded user: ${u.email} (${u.role}${u.accountantType ? ` - ${u.accountantType}` : ''})${linkedMemberId ? ` [linked memberId: ${linkedMemberId}]` : ''}`);
      }
    }

    console.log('User seeding completed successfully.');
  } catch (error) {
    console.error('Error during seeding:', error);
    process.exit(1);
  } finally {
    await mongoose.disconnect();
    console.log('Database disconnected.');
  }
}

seed();
