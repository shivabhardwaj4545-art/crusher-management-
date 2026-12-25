import { BadRequestException } from "@nestjs/common";
import { Prisma } from "@prisma/client";

export interface WhatsappDeliveryResult {
  sent: boolean;
  mode: "CLOUD_API" | "WEBHOOK" | "WA_ME_FALLBACK";
  messageId: string | null;
  phone: string;
  waDigits: string;
  missingPhone: boolean;
  hasPdf: boolean;
  customerName: string;
  totalOutstandingRs: string;
  formattedMessage: string;
  waMeUrl: string;
}

export function normalizeWhatsappDigits(raw?: string | null): string {
  const digits = String(raw ?? "").replace(/\D+/g, "");
  if (digits.length === 10) return `91${digits}`;
  if (digits.length === 11 && digits.startsWith("0")) return `91${digits.slice(1)}`;
  return digits.length >= 10 ? digits : "";
}

export function formatInrPlain(v: Prisma.Decimal | string | number): string {
  const num = Number(v || 0);
  return `Rs. ${num.toLocaleString("en-IN", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

export function getWhatsappIntegrationStatus() {
  const cloudPhoneId = process.env.WHATSAPP_CLOUD_PHONE_NUMBER_ID?.trim();
  const cloudToken = process.env.WHATSAPP_CLOUD_ACCESS_TOKEN?.trim();
  const webhookUrl = process.env.WHATSAPP_WEBHOOK_URL?.trim();
  const cloudApiConfigured = Boolean(cloudPhoneId && cloudToken);
  const webhookConfigured = Boolean(webhookUrl);
  const mode: "CLOUD_API" | "WEBHOOK" | "WA_ME_FALLBACK" = cloudApiConfigured
    ? "CLOUD_API"
    : webhookConfigured
    ? "WEBHOOK"
    : "WA_ME_FALLBACK";

  return {
    mode,
    configured: cloudApiConfigured || webhookConfigured,
    cloudApiConfigured,
    webhookConfigured,
  };
}

/**
 * Shared WhatsApp sender for both Dispatch Slip PDFs and Customer Balance Reminders.
 * Automatically delivers via Meta Cloud API / Webhook when configured, otherwise
 * returns a formatted `wa.me` fallback link so instant 1-click reminders always work.
 */
export async function deliverWhatsappDocumentOrText(params: {
  rawPhone: string;
  customerName: string;
  slipOrRefNumber: string;
  totalOutstandingRs: string;
  fileName: string;
  pdfBase64?: string;
  formattedMessage: string;
}): Promise<WhatsappDeliveryResult> {
  const status = getWhatsappIntegrationStatus();
  const waDigits = normalizeWhatsappDigits(params.rawPhone);
  const waMeUrl = waDigits
    ? `https://wa.me/${waDigits}?text=${encodeURIComponent(params.formattedMessage)}`
    : `https://wa.me/?text=${encodeURIComponent(params.formattedMessage)}`;

  if (status.cloudApiConfigured && waDigits) {
    const phoneNumberId = process.env.WHATSAPP_CLOUD_PHONE_NUMBER_ID!.trim();
    const accessToken = process.env.WHATSAPP_CLOUD_ACCESS_TOKEN!.trim();
    let mediaId: string | undefined;

    if (params.pdfBase64) {
      const pdfBuf = Buffer.from(params.pdfBase64, "base64");
      const form = new FormData();
      form.append("messaging_product", "whatsapp");
      form.append("type", "application/pdf");
      form.append(
        "file",
        new Blob([pdfBuf], { type: "application/pdf" }),
        params.fileName
      );
      const mediaRes = await fetch(
        `https://graph.facebook.com/v21.0/${phoneNumberId}/media`,
        {
          method: "POST",
          headers: { Authorization: `Bearer ${accessToken}` },
          body: form,
        }
      );
      if (mediaRes.ok) {
        const mediaJson = (await mediaRes.json()) as { id?: string };
        mediaId = mediaJson.id;
      }
    }

    const payload = mediaId
      ? {
          messaging_product: "whatsapp",
          to: waDigits,
          type: "document",
          document: {
            id: mediaId,
            filename: params.fileName,
            caption: params.formattedMessage.slice(0, 1020),
          },
        }
      : {
          messaging_product: "whatsapp",
          to: waDigits,
          type: "text",
          text: { body: params.formattedMessage },
        };

    const msgRes = await fetch(
      `https://graph.facebook.com/v21.0/${phoneNumberId}/messages`,
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${accessToken}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify(payload),
      }
    );

    if (!msgRes.ok) {
      const errBody = await msgRes.text();
      throw new BadRequestException(
        `WhatsApp Cloud API delivery failed (${msgRes.status}): ${errBody.slice(0, 200)}`
      );
    }

    const msgJson = (await msgRes.json()) as {
      messages?: Array<{ id?: string }>;
    };

    return {
      sent: true,
      mode: "CLOUD_API",
      messageId: msgJson.messages?.[0]?.id ?? null,
      phone: params.rawPhone,
      waDigits,
      missingPhone: false,
      hasPdf: Boolean(mediaId),
      customerName: params.customerName,
      totalOutstandingRs: params.totalOutstandingRs,
      formattedMessage: params.formattedMessage,
      waMeUrl,
    };
  }

  if (status.webhookConfigured && waDigits) {
    const webhookUrl = process.env.WHATSAPP_WEBHOOK_URL!.trim();
    const webhookToken = process.env.WHATSAPP_WEBHOOK_TOKEN?.trim();
    const whRes = await fetch(webhookUrl, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        ...(webhookToken ? { Authorization: `Bearer ${webhookToken}` } : {}),
      },
      body: JSON.stringify({
        phone: waDigits,
        rawPhone: params.rawPhone,
        customerName: params.customerName,
        slipNumber: params.slipOrRefNumber,
        totalOutstandingRs: params.totalOutstandingRs,
        fileName: params.fileName,
        pdfBase64: params.pdfBase64 || null,
        caption: params.formattedMessage,
      }),
    });
    if (!whRes.ok) {
      const errBody = await whRes.text();
      throw new BadRequestException(
        `WhatsApp webhook failed (${whRes.status}): ${errBody.slice(0, 200)}`
      );
    }

    return {
      sent: true,
      mode: "WEBHOOK",
      messageId: null,
      phone: params.rawPhone,
      waDigits,
      missingPhone: false,
      hasPdf: Boolean(params.pdfBase64),
      customerName: params.customerName,
      totalOutstandingRs: params.totalOutstandingRs,
      formattedMessage: params.formattedMessage,
      waMeUrl,
    };
  }

  return {
    sent: false,
    mode: "WA_ME_FALLBACK",
    messageId: null,
    phone: params.rawPhone,
    waDigits,
    missingPhone: !waDigits,
    hasPdf: false,
    customerName: params.customerName,
    totalOutstandingRs: params.totalOutstandingRs,
    formattedMessage: params.formattedMessage,
    waMeUrl,
  };
}
