import nodemailer from 'nodemailer';
import { logger } from './logger.js';

export function isSmtpConfigured(): boolean {
  return Boolean(process.env.SMTP_HOST && process.env.SMTP_USER && process.env.SMTP_PASS);
}

export async function sendPasswordResetEmail(
  toEmail: string,
  userName: string,
  resetUrl: string,
  resetToken: string
): Promise<boolean> {
  if (!isSmtpConfigured()) {
    return false;
  }

  const port = Number(process.env.SMTP_PORT || 465);
  const secure = process.env.SMTP_SECURE
    ? process.env.SMTP_SECURE === 'true'
    : port === 465;

  const transporter = nodemailer.createTransport({
    host: process.env.SMTP_HOST,
    port,
    secure,
    auth: {
      user: process.env.SMTP_USER,
      pass: process.env.SMTP_PASS,
    },
  });

  const fromAddress = process.env.SMTP_FROM || `NS Foundation <${process.env.SMTP_USER}>`;

  await transporter.sendMail({
    from: fromAddress,
    to: toEmail,
    subject: 'NS Foundation — Password Reset Request / পাসওয়ার্ড রিসেট অনুরোধ',
    text: [
      `Hello ${userName},`,
      '',
      'We received a request to reset your NS Foundation account password.',
      `Reset Link (valid for 15 minutes): ${resetUrl}`,
      `Or enter this Reset Token: ${resetToken}`,
      '',
      'If you did not request this, please ignore this email or contact the Super Admin immediately.',
    ].join('\n'),
    html: `
      <div style="font-family: Arial, sans-serif; max-width: 560px; margin: 0 auto; padding: 24px; background: #0B0F19; color: #F9FAFB; border-radius: 12px; border: 1px solid #1F2937;">
        <h2 style="margin: 0 0 12px; color: #60A5FA;">NS Foundation — Password Reset</h2>
        <p style="font-size: 14px; line-height: 1.6; color: #E5E7EB;">Hello <strong>${userName}</strong>,</p>
        <p style="font-size: 14px; line-height: 1.6; color: #D1D5DB;">
          We received a password reset request for your NS Foundation account. Click the button below within <strong>15 minutes</strong> to set a new password:
        </p>
        <p style="margin: 22px 0;">
          <a href="${resetUrl}" style="display: inline-block; padding: 12px 20px; background: #2563EB; color: #FFFFFF; text-decoration: none; font-weight: bold; border-radius: 8px;">
            Reset Password
          </a>
        </p>
        <p style="font-size: 12px; color: #9CA3AF;">Or copy &amp; paste this token on the Password Reset page:</p>
        <p style="font-family: monospace; font-size: 12px; background: #111827; padding: 10px 12px; border-radius: 6px; word-break: break-all; color: #34D399;">${resetToken}</p>
        <p style="font-size: 12px; color: #9CA3AF; margin-top: 20px;">
          If you did not request this reset, you can safely ignore this message.
        </p>
      </div>
    `,
  });

  logger.info(`Password reset email sent to ${toEmail}`, { component: 'Mailer' });
  return true;
}
