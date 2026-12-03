import nodemailer from 'nodemailer';
import { recordSystemLog } from '../services/systemLogger.js';

const getTransporter = () => {
  const { SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASS } = process.env;
  const port = Number(SMTP_PORT || 587);

  if (!SMTP_HOST || !SMTP_USER || !SMTP_PASS) {
    const error = new Error('SMTP_NOT_CONFIGURED');
    error.code = 'SMTP_NOT_CONFIGURED';
    throw error;
  }
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    const error = new Error('SMTP_INVALID_CONFIGURATION');
    error.code = 'SMTP_INVALID_CONFIGURATION';
    throw error;
  }

  return nodemailer.createTransport({
    host: SMTP_HOST,
    port,
    secure: port === 465,
    auth: { user: SMTP_USER, pass: SMTP_PASS },
  });
};

const emailShell = (title, body) => `
  <!doctype html>
  <html lang="en">
    <head>
      <meta name="viewport" content="width=device-width, initial-scale=1">
      <meta charset="utf-8">
      <style>
        @media only screen and (max-width: 600px) {
          .email-card { padding: 24px 18px !important; }
          .email-container { width: 100% !important; }
        }
      </style>
    </head>
    <body style="margin:0;background:#f1f5f9;font-family:Arial,sans-serif;color:#1e293b;">
      <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background:#f1f5f9;padding:24px 12px;">
        <tr><td align="center">
          <table role="presentation" class="email-container" width="600" cellspacing="0" cellpadding="0" style="width:100%;max-width:600px;background:#ffffff;border-radius:12px;overflow:hidden;">
            <tr><td style="background:#173b67;padding:20px 28px;color:#ffffff;font-size:18px;font-weight:bold;">HRMS Portal</td></tr>
            <tr><td class="email-card" style="padding:32px 28px;">
              <h1 style="font-size:22px;line-height:1.3;margin:0 0 16px;">${title}</h1>
              ${body}
              <p style="font-size:13px;color:#64748b;margin:24px 0 0;">If you did not request this, you can safely ignore this email.</p>
            </td></tr>
            <tr><td style="padding:16px 28px;background:#f8fafc;color:#64748b;font-size:12px;">This is an automated message from HRMS Portal.</td></tr>
          </table>
        </td></tr>
      </table>
    </body>
  </html>
`;

const sendEmail = async ({ to, subject, html, text }) => {
  let transporter;
  try {
    transporter = getTransporter();
    await transporter.sendMail({
      from: process.env.SMTP_FROM || process.env.SMTP_USER,
      to,
      subject,
      html,
      text,
    });
  } catch (error) {
    recordSystemLog({
      level: 'error',
      severity: 'ERROR',
      module: 'SMTP',
      operation: 'email delivery',
      message: 'SMTP email delivery failed',
      errorCode: error.code,
      errorMessage: error.message,
    });
    throw error;
  } finally {
    transporter?.close();
  }
};

const sendPasswordResetEmail = async (email, resetLink) => {
  await sendEmail({
    to: email,
    subject: 'Reset your HRMS Portal password',
    text: `Use this secure link to reset your HRMS Portal password. It expires in 15 minutes: ${resetLink}`,
    html: emailShell(
      'Reset your password',
      `<p style="font-size:15px;line-height:1.6;">We received a request to reset the password for your HRMS Portal account.</p>
       <p style="margin:24px 0;"><a href="${resetLink}" style="display:inline-block;background:#2563eb;color:#ffffff;text-decoration:none;padding:12px 20px;border-radius:6px;font-weight:bold;">Continue password reset</a></p>
       <p style="font-size:14px;line-height:1.6;color:#475569;">This one-time link expires in 15 minutes.</p>
       <p style="font-size:13px;line-height:1.6;color:#64748b;">If the button does not work, copy and paste this address into your browser:<br><a href="${resetLink}" style="word-break:break-all;color:#2563eb;">${resetLink}</a></p>`
    ),
  });
};

const sendPasswordResetOtpEmail = async (email, otp) => {
  await sendEmail({
    to: email,
    subject: 'Your HRMS Portal password reset code',
    text: `Your password reset verification code is ${otp}. It expires in 5 minutes.`,
    html: emailShell(
      'Verify your password reset',
      `<p style="font-size:15px;line-height:1.6;">Enter this verification code to finish resetting your password.</p>
       <p style="margin:24px 0;padding:16px;background:#f1f5f9;border-radius:8px;text-align:center;font-size:30px;letter-spacing:8px;font-weight:bold;color:#173b67;">${otp}</p>
       <p style="font-size:14px;line-height:1.6;color:#475569;">This code expires in 5 minutes and can be used once.</p>`
    ),
  });
};

const sendPasswordResetConfirmationEmail = async (email) => {
  await sendEmail({
    to: email,
    subject: 'Your HRMS Portal password was changed',
    text: 'Your HRMS Portal password was successfully changed. If you did not make this change, contact your administrator immediately.',
    html: emailShell(
      'Password changed',
      '<p style="font-size:15px;line-height:1.6;">Your HRMS Portal password was successfully changed. If you did not make this change, contact your administrator immediately.</p>'
    ),
  });
};

const verifySmtpConnection = async () => {
  let transporter;
  try {
    transporter = getTransporter();
    await transporter.verify();
  } catch (error) {
    recordSystemLog({
      level: 'error',
      severity: 'ERROR',
      module: 'SMTP',
      operation: 'connection verification',
      message: 'SMTP connection verification failed',
      errorCode: error.code,
      errorMessage: error.message,
    });
    throw error;
  } finally {
    transporter?.close();
  }
};

const sendSmtpTestEmail = async (email) => {
  await sendEmail({
    to: email,
    subject: 'HRMS Portal SMTP delivery test',
    text: 'This message confirms that the HRMS Portal SMTP delivery configuration is working.',
    html: emailShell(
      'Email delivery test',
      '<p style="font-size:15px;line-height:1.6;">This message confirms that the HRMS Portal email delivery configuration is working.</p>'
    ),
  });
};

const emailService = {
  sendPasswordResetEmail,
  sendPasswordResetOtpEmail,
  sendPasswordResetConfirmationEmail,
  verifySmtpConnection,
  sendSmtpTestEmail,
};

export default emailService;
