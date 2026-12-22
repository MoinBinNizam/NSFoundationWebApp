import mongoose, { Schema, Model } from 'mongoose';
import { IUser, UserRole, MemberDesignation, AccountantType, UserStatus, CustodyChannel } from '../types/models.js';

const userSchema = new Schema<IUser>(
  {
    name: {
      type: String,
      required: [true, 'User name is required'],
      trim: true,
    },
    email: {
      type: String,
      required: [true, 'User email is required'],
      unique: true,
      lowercase: true,
      trim: true,
      index: true,
    },
    phone: {
      type: String,
      trim: true,
    },
    passwordHash: {
      type: String,
      required: [true, 'Password hash is required'],
      select: false, // Do not return password hash by default in queries
    },
    role: {
      type: String,
      enum: Object.values(UserRole),
      default: UserRole.MEMBER,
      required: true,
      index: true,
    },
    designation: {
      type: String,
      enum: [...Object.values(MemberDesignation), null],
      default: null,
      index: true,
    },
    memberId: {
      type: Schema.Types.ObjectId,
      ref: 'Member',
    },
    accountantType: {
      type: String,
      enum: [...Object.values(AccountantType), null],
      default: null,
      index: true,
    },
    linkedGatewayChannels: [{ type: String, enum: Object.values(CustodyChannel) }],
    gatewayAccessKeyHash: { type: String, select: false, default: null },
    gatewayAccessKeyPrefix: { type: String, default: null },
    sessionVersion: { type: Number, default: 0, min: 0 },
    passwordResetTokenHash: { type: String, select: false, default: null },
    passwordResetExpiresAt: { type: Date, select: false, default: null },
    mustChangePassword: { type: Boolean, default: false, index: true },
    temporaryPasswordExpiresAt: { type: Date, default: null },
    passwordChangedAt: { type: Date, default: null },
    lastLoginAt: { type: Date, default: null },
    emailVerifiedAt: { type: Date, default: null },
    googleId: { type: String, default: null },
    failedLoginAttempts: { type: Number, default: 0, min: 0 },
    lockoutUntil: { type: Date, default: null },
    isLoginLocked: { type: Boolean, default: false, index: true },
    lockedAt: { type: Date, default: null },
    lockReason: { type: String, default: null },
    offboardedAt: { type: Date, default: null },
    offboardedBy: { type: Schema.Types.ObjectId, ref: 'User', default: null },
    signatureImage: { type: String, default: null },
    status: {
      type: String,
      enum: Object.values(UserStatus),
      default: UserStatus.ACTIVE,
      index: true,
    },
  },
  {
    timestamps: true,
  }
);
userSchema.index({ memberId: 1 }, { unique: true, sparse: true });

export const User: Model<IUser> = mongoose.model<IUser>('User', userSchema);
export default User;
