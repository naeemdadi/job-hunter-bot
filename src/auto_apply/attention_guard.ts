import type { Page } from "playwright";

export interface AttentionBlocker {
  type: "captcha" | "mfa" | "login" | "legal_attestation" | "site_error";
  description: string;
  selector?: string;
}

/**
 * Scans the current page for attention blockers (CAPTCHA, MFA, Login walls)
 * inspired by vaibhavarora14/job-application-agent attention queue
 */
export async function detectAttentionBlockers(page: Page): Promise<AttentionBlocker | null> {
  // 1. Check for Active Interactive CAPTCHA (Cloudflare Turnstile, Google reCAPTCHA v2, hCaptcha)
  const captchaSelectors = [
    "iframe[src*='recaptcha/api2/bframe']",
    "iframe[src*='recaptcha/enterprise/bframe']",
    "iframe[src*='hcaptcha.com/box']",
    "iframe[src*='turnstile']",
    "iframe[src*='challenges.cloudflare.com']",
    "div.g-recaptcha:not([data-size='invisible'])",
    "div.h-captcha",
    "#cf-turnstile",
  ];

  for (const sel of captchaSelectors) {
    try {
      const el = page.locator(sel).first();
      if (await el.isVisible({ timeout: 500 })) {
        const box = await el.boundingBox();
        if (box && box.width >= 60 && box.height >= 40) {
          const src = (await el.getAttribute("src")) || "";
          if (src.includes("badge")) continue; // Skip invisible score badge

          return {
            type: "captcha",
            description: "Interactive CAPTCHA challenge detected on page. Please complete the CAPTCHA in the open browser.",
            selector: sel,
          };
        }
      }
    } catch (_) {}
  }

  // 2. Check for Password / MFA / OTP Login Walls (e.g. Workday sign-in, Greenhouse portal login)
  try {
    const passwordInput = page.locator("input[type='password'], input[name*='passcode'], input[name*='otp']").first();
    if (await passwordInput.isVisible({ timeout: 500 })) {
      return {
        type: "mfa",
        description: "Login / Passcode authentication wall detected. Please sign in or enter OTP.",
        selector: "input[type='password']",
      };
    }
  } catch (_) {}

  // 3. Check for Site Error / Access Denied
  try {
    const bodyText = await page.innerText("body");
    if (/access denied|403 forbidden|error 1020|blocked by cloudflare/i.test(bodyText)) {
      return {
        type: "site_error",
        description: "Access blocked or protected by Cloudflare firewall.",
      };
    }
  } catch (_) {}

  return null;
}

/**
 * Pauses execution and highlights blocker element on screen for human assistance
 */
export async function handleAttentionBlocker(page: Page, blocker: AttentionBlocker): Promise<void> {
  console.log(`\n🚨 ATTENTION REQUIRED: ${blocker.type.toUpperCase()}`);
  console.log(`ℹ️  ${blocker.description}`);
  console.log(`👉 Please interact with the open browser window to clear this step.`);

  // Highlight blocker element on screen with a blinking amber border
  if (blocker.selector) {
    try {
      await page.evaluate((sel) => {
        const el = document.querySelector(sel);
        if (el) {
          (el as HTMLElement).style.outline = "4px solid #F59E0B";
          (el as HTMLElement).style.boxShadow = "0 0 15px rgba(245, 158, 11, 0.6)";
        }
      }, blocker.selector);
    } catch (_) {}
  }

  // Wait up to 60 seconds for blocker to clear
  for (let i = 0; i < 30; i++) {
    await page.waitForTimeout(2000);
    const stillBlocked = await detectAttentionBlockers(page);
    if (!stillBlocked) {
      console.log(`✅ Blocker cleared! Resuming automated application flow...\n`);
      return;
    }
  }
}
