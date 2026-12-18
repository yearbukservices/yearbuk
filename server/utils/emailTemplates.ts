/**
 * Yearbuk transactional email templates.
 * Minimal dark-navy styling aligned with the application design system.
 */

interface EmailButton {
  text: string;
  url: string;
  color?: 'blue' | 'green' | 'purple';
}

interface EmailTemplateOptions {
  title: string;
  preheader?: string;
  greeting?: string;
  body: string;
  button?: EmailButton;
  footer?: string;
  showLogo?: boolean;
}

const escapeHtml = (value: string): string =>
  value.replace(/[&<>"']/g, (character) => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;',
  })[character] || character);

export function createEmailTemplate(options: EmailTemplateOptions): string {
  const {
    title,
    preheader = '',
    greeting = '',
    body,
    button,
    footer = 'This is an automated message. Please do not reply.',
    showLogo = true,
  } = options;

  const buttonHtml = button ? `
    <table role="presentation" cellspacing="0" cellpadding="0" border="0" style="margin:28px 0 8px;">
      <tr>
        <td align="center" bgcolor="#2563eb" style="border-radius:8px;">
          <a href="${escapeHtml(button.url)}"
             style="display:inline-block;padding:13px 24px;color:#ffffff;text-decoration:none;font-family:Arial,sans-serif;font-size:15px;font-weight:600;border-radius:8px;">
            ${escapeHtml(button.text)}
          </a>
        </td>
      </tr>
    </table>
  ` : '';

  return `
    <!DOCTYPE html>
    <html lang="en">
      <head>
        <meta charset="UTF-8">
        <meta name="viewport" content="width=device-width, initial-scale=1.0">
        <meta http-equiv="X-UA-Compatible" content="IE=edge">
        <title>${escapeHtml(title)}</title>
        ${preheader ? `<meta name="description" content="${escapeHtml(preheader)}">` : ''}
      </head>
      <body style="margin:0;padding:0;background-color:#07152f;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Arial,sans-serif;color:#ffffff;">
        ${preheader ? `<div style="display:none;max-height:0;overflow:hidden;opacity:0;color:transparent;">${escapeHtml(preheader)}</div>` : ''}
        <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" bgcolor="#07152f" style="background-color:#07152f;">
          <tr>
            <td align="center" style="padding:32px 16px;">
              <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="max-width:560px;background-color:#0b1d3a;border:1px solid rgba(255,255,255,0.15);border-radius:12px;">
                ${showLogo ? `
                  <tr>
                    <td style="padding:24px 28px;border-bottom:1px solid rgba(255,255,255,0.10);">
                      <div style="font-size:23px;line-height:1.2;font-weight:700;letter-spacing:-0.4px;color:#ffffff;">Yearbuk</div>
                      <div style="margin-top:5px;font-size:12px;line-height:1.5;color:#93c5fd;">Where School Memories Live Forever</div>
                    </td>
                  </tr>
                ` : ''}
                <tr>
                  <td style="padding:30px 28px 32px;">
                    ${greeting ? `<p style="margin:0 0 18px;color:#ffffff;font-size:17px;line-height:1.5;font-weight:600;">${greeting}</p>` : ''}
                    <div style="color:#cbd5e1;font-size:15px;line-height:1.7;">
                      ${body}
                    </div>
                    ${buttonHtml}
                  </td>
                </tr>
                <tr>
                  <td style="padding:18px 28px;border-top:1px solid rgba(255,255,255,0.10);">
                    <p style="margin:0;color:#94a3b8;font-size:12px;line-height:1.6;">${footer}</p>
                    <p style="margin:10px 0 0;color:#64748b;font-size:11px;line-height:1.5;">© ${new Date().getFullYear()} Yearbuk</p>
                  </td>
                </tr>
              </table>
            </td>
          </tr>
        </table>
      </body>
    </html>
  `;
}

export function createPasswordResetEmail(resetLink: string): string {
  return createEmailTemplate({
    title: 'Reset Your Yearbuk Password',
    preheader: 'Reset your password to regain access to your account',
    greeting: 'Hello,',
    body: `
      <p style="margin:0 0 14px;">We received a request to reset the password for your Yearbuk account.</p>
      <p style="margin:0;">Use the button below to create a new password. If you did not request this, you can ignore this email.</p>
    `,
    button: { text: 'Reset Password', url: resetLink },
    footer: 'This password reset link will expire in 30 minutes. Your password will remain unchanged unless you complete the reset.',
  });
}

export function createPasswordChangedEmail(): string {
  return createEmailTemplate({
    title: 'Password Changed Successfully',
    preheader: 'Your Yearbuk password has been updated',
    greeting: 'Password updated',
    body: `
      <p style="margin:0 0 14px;">Your Yearbuk password was successfully changed.</p>
      <p style="margin:0;">If you did not make this change, please contact our support team immediately.</p>
    `,
    footer: 'This is a security notification. Please do not reply to this email.',
  });
}

export function createVerificationEmail(verificationLink: string): string {
  return createEmailTemplate({
    title: 'Verify Your Yearbuk Account',
    preheader: 'Complete your registration by verifying your email',
    greeting: 'Welcome to Yearbuk!',
    body: `
      <p style="margin:0 0 14px;">Thank you for creating your account. We’re glad to have you join Yearbuk.</p>
      <p style="margin:0;">To complete your registration and start exploring yearbooks and memories, verify your email address using the button below.</p>
    `,
    button: { text: 'Verify Email Address', url: verificationLink },
    footer: 'This verification link will expire in 24 hours. If you did not create this account, you can safely ignore this email.',
  });
}

export function createSchoolVerificationEmail(verificationLink: string, schoolName: string): string {
  return createEmailTemplate({
    title: 'Verify Your Organization Registration',
    preheader: 'Complete your organization registration',
    greeting: `Hello from ${escapeHtml(schoolName)},`,
    body: `
      <p style="margin:0 0 14px;">Thank you for registering <strong style="color:#ffffff;">${escapeHtml(schoolName)}</strong> with Yearbuk.</p>
      <p style="margin:0 0 14px;">Verify your email address to complete your organization registration.</p>
      <p style="margin:0;">After verification, our team will review your registration. You’ll receive an update when the review is complete.</p>
    `,
    button: { text: 'Verify Organization Email', url: verificationLink },
    footer: 'If you did not submit this organization registration, you can ignore this email.',
  });
}

export function createSchoolApprovalEmail(
  schoolName: string,
  adminUsername: string,
  adminPassword: string,
  loginUrl: string
): string {
  return createEmailTemplate({
    title: 'Organization Registration Approved',
    preheader: 'Your organization has been approved on Yearbuk',
    greeting: 'Your organization is approved',
    body: `
      <p style="margin:0 0 16px;"><strong style="color:#ffffff;">${escapeHtml(schoolName)}</strong> has been approved and is now active on Yearbuk.</p>
      <p style="margin:0 0 10px;color:#ffffff;font-weight:600;">Administrator sign-in details</p>
      <p style="margin:0 0 6px;">Username: <strong style="color:#ffffff;">${escapeHtml(adminUsername)}</strong></p>
      <p style="margin:0 0 14px;">Temporary password: <strong style="color:#ffffff;">${escapeHtml(adminPassword)}</strong></p>
      <p style="margin:0;">Please change the temporary password immediately after your first login.</p>
    `,
    button: { text: 'Open Yearbuk', url: loginUrl },
    footer: 'Keep your administrator credentials private. Yearbuk support will never ask you to share your password.',
  });
}

export function createSchoolRejectionEmail(
  schoolName: string,
  rejectionReason: string
): string {
  return createEmailTemplate({
    title: 'Organization Registration Update',
    preheader: 'Update regarding your organization registration',
    greeting: 'An update on your registration',
    body: `
      <p style="margin:0 0 14px;">Thank you for your interest in registering <strong style="color:#ffffff;">${escapeHtml(schoolName)}</strong> with Yearbuk.</p>
      <p style="margin:0 0 8px;color:#ffffff;font-weight:600;">Registration requires further review</p>
      <p style="margin:0 0 14px;">${escapeHtml(rejectionReason)}</p>
      <p style="margin:0;">If you have questions or would like to discuss this further, please contact our support team.</p>
    `,
    footer: 'We appreciate your understanding. Our team is here to help if you need assistance.',
  });
}

export function createTestEmail(): string {
  return createEmailTemplate({
    title: 'Yearbuk Email System Test',
    preheader: 'Testing email delivery',
    greeting: 'Email delivery test',
    body: `
      <p style="margin:0 0 12px;">This is a test email from Yearbuk’s automated email system.</p>
      <p style="margin:0;">If you received this message, email delivery is working.</p>
    `,
    footer: 'This is an automated test message.',
  });
}

export function createTwoFactorAuthEmail(code: string): string {
  return createEmailTemplate({
    title: 'Your Security Code - Yearbuk',
    preheader: 'Your two-factor authentication code',
    greeting: 'Security verification',
    body: `
      <p style="margin:0 0 16px;">A login attempt to your Yearbuk account requires verification. Enter this code to complete your sign-in:</p>
      <p style="margin:0 0 16px;padding:18px;background-color:#07152f;border:1px solid rgba(255,255,255,0.15);border-radius:8px;text-align:center;color:#ffffff;font-family:'Courier New',monospace;font-size:32px;font-weight:700;letter-spacing:7px;">${escapeHtml(code)}</p>
      <p style="margin:0 0 14px;">This code expires in 5 minutes and can only be used once.</p>
      <p style="margin:0;">If you did not request this code, someone may be trying to access your account. Please secure your account immediately.</p>
    `,
    footer: 'This is an automated security message. Never share your verification codes with anyone.',
  });
}

export function createTwoFactorSettingChangeEmail(code: string, enabled: boolean): string {
  const action = enabled ? 'turn on' : 'turn off';
  return createEmailTemplate({
    title: 'Confirm Two-Factor Authentication Change',
    preheader: 'Confirm your Yearbuk security setting',
    greeting: 'Confirm security setting change',
    body: `
      <p style="margin:0 0 16px;">You requested to ${action} two-factor authentication for your Yearbuk account. Enter this code to confirm the change:</p>
      <p style="margin:0 0 16px;padding:18px;background-color:#07152f;border:1px solid rgba(255,255,255,0.15);border-radius:8px;text-align:center;color:#ffffff;font-family:'Courier New',monospace;font-size:32px;font-weight:700;letter-spacing:7px;">${escapeHtml(code)}</p>
      <p style="margin:0;">This code expires in 5 minutes and can only be used once. If you did not request this change, secure your account immediately.</p>
    `,
    footer: 'This is an automated security message. Never share your verification codes with anyone.',
  });
}
