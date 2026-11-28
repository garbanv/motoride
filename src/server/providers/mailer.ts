import "server-only";
import nodemailer, { type Transporter } from "nodemailer";

export type Mail = { to: string; subject: string; text: string; html?: string };

export interface Mailer {
  send(mail: Mail): Promise<void>;
}

class SmtpMailer implements Mailer {
  private transport: Transporter;
  constructor() {
    this.transport = nodemailer.createTransport({
      host: process.env.SMTP_HOST ?? "localhost",
      port: Number(process.env.SMTP_PORT ?? 1025),
      secure: process.env.SMTP_SECURE === "true",
      auth: process.env.SMTP_USER
        ? { user: process.env.SMTP_USER, pass: process.env.SMTP_PASSWORD ?? "" }
        : undefined,
    });
  }
  async send(mail: Mail) {
    await this.transport.sendMail({
      from: process.env.MAIL_FROM ?? "MotoRide <no-reply@motoride.local>",
      ...mail,
    });
  }
}

let instance: Mailer | undefined;
export function getMailer(): Mailer {
  instance ??= new SmtpMailer();
  return instance;
}
