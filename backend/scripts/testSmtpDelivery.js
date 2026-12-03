import '../config/loadEnv.js';
import emailService from '../utils/email.js';

const recipient = process.env.SMTP_TEST_TO || process.env.SMTP_USER;
if (!recipient || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(recipient)) {
  console.error('Set SMTP_TEST_TO to a real mailbox or configure a valid SMTP_USER.');
  process.exitCode = 1;
} else {
  try {
    await emailService.verifySmtpConnection();
    await emailService.sendSmtpTestEmail(recipient);
    console.log('SMTP connection succeeded and the test message was accepted for delivery.');
  } catch (error) {
    console.error(`SMTP delivery test failed (${error.code || 'unknown'}).`);
    process.exitCode = 1;
  }
}
