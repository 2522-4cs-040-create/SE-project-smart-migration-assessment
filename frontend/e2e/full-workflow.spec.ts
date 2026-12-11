import { expect, test, type Browser, type Page } from '@playwright/test';

const PASSWORD = 'Demo@12345';
const pdf = (name: string) => ({ name, mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4\n%demo\ntrailer<<>>\n%%EOF') });

async function loginAs(browser: Browser, email: string): Promise<Page> {
  const page = await (await browser.newContext()).newPage();
  await page.goto('/login');
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Password').fill(PASSWORD);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await page.waitForURL(/\/(customer|reviewer|owner)$/);
  return page;
}

test('T15 UI: customer → payment → owner assignment → reviewer assessment → approval → released report', async ({ browser }) => {
  // ---- Customer: evidence, submit, simulated payment
  const customer = await loginAs(browser, 'customer@example.com');
  await expect(customer.getByRole('heading', { name: /Welcome, Ayesha/ })).toBeVisible();
  await customer.getByRole('link', { name: /^Open PA-/ }).first().click();
  const appId = customer.url().split('/').pop()!;

  await customer.getByLabel('Document type').selectOption('IDENTITY');
  await customer.getByLabel('File').setInputFiles(pdf('passport.pdf'));
  await customer.getByRole('button', { name: 'Upload' }).click();
  await expect(customer.getByText('passport.pdf uploaded.')).toBeVisible();
  await customer.getByLabel('Document type').selectOption('EDUCATION');
  await customer.getByLabel('File').setInputFiles(pdf('degree.pdf'));
  await customer.getByRole('button', { name: 'Upload' }).click();
  await expect(customer.getByText('degree.pdf uploaded.')).toBeVisible();

  await customer.getByRole('button', { name: 'Submit application' }).click();
  await customer.getByRole('dialog').getByRole('button', { name: 'Submit', exact: true }).click();
  await expect(customer.getByText('Application submitted.')).toBeVisible();

  await customer.getByRole('button', { name: 'Pay assessment fee' }).click();
  await customer.getByRole('button', { name: 'Continue to checkout' }).click();
  await expect(customer.getByText('SIMULATED PAYMENT PROVIDER')).toBeVisible();
  await customer.getByRole('button', { name: 'Simulate successful payment' }).click();
  await expect(customer.getByText(/Payment confirmed by the server/)).toBeVisible();

  // ---- Owner: assign reviewer
  const owner = await loginAs(browser, 'owner@example.com');
  await expect(owner.getByRole('heading', { name: 'Business overview' })).toBeVisible();
  await owner.goto(`/owner/applications/${appId}`);
  const value = await owner.locator('option', { hasText: 'Sara Reviewer' }).getAttribute('value');
  await owner.getByLabel('Reviewer').selectOption(value!);
  await owner.getByRole('button', { name: 'Assign', exact: true }).click();
  await expect(owner.getByText('Assignment saved.')).toBeVisible();

  // ---- Reviewer: verify evidence, assess, draft, approve, release
  const reviewer = await loginAs(browser, 'reviewer@example.com');
  await reviewer.goto(`/reviewer/cases/${appId}`);
  await reviewer.getByRole('button', { name: 'Start assessment' }).click();
  await expect(reviewer.getByText('Assessment started.')).toBeVisible();
  for (const name of ['passport.pdf', 'degree.pdf']) {
    await reviewer.getByRole('row', { name: new RegExp(name) }).getByRole('button', { name: 'Verify' }).click();
    await expect(reviewer.getByText(`${name} verified.`)).toBeVisible();
  }
  await reviewer.getByRole('button', { name: 'Calculate scores' }).click();
  await expect(reviewer.getByText('Scores calculated on the server.')).toBeVisible();
  await reviewer.getByRole('button', { name: 'Generate draft report →' }).click();
  await expect(reviewer.getByRole('heading', { name: 'Report preview' })).toBeVisible();
  await expect(reviewer.getByText(/not visible to the customer/)).toBeVisible();

  await reviewer.getByRole('button', { name: 'Approve report' }).click();
  await reviewer.getByRole('dialog').getByRole('checkbox').check();
  await reviewer.getByRole('dialog').getByRole('button', { name: 'Approve', exact: true }).click();
  await expect(reviewer.getByText(/Report approved/)).toBeVisible();
  await reviewer.getByRole('button', { name: 'Release to customer' }).click();
  await reviewer.getByRole('dialog').getByRole('button', { name: 'Release', exact: true }).click();
  await expect(reviewer.getByText('Report released to the customer.')).toBeVisible();

  // ---- Customer: sees the released report
  await customer.goto('/customer');
  await customer.getByRole('link', { name: 'View report →' }).first().click();
  await expect(customer.getByRole('heading', { name: 'Assessment report' })).toBeVisible();
  await expect(customer.getByRole('heading', { name: 'Recommended destinations' })).toBeVisible();
  await expect(customer.getByText(/not a probability of visa approval/)).toBeVisible();
  await expect(customer.getByLabel('Score 81 out of 100').first()).toBeVisible();
});

test('role guards: customer cannot open owner pages; public cannot reach dashboards', async ({ browser }) => {
  const anon = await (await browser.newContext()).newPage();
  await anon.goto('/owner');
  await expect(anon).toHaveURL(/\/login$/);
  const customer = await loginAs(browser, 'customer2@example.com');
  await customer.goto('/owner/payments');
  await expect(customer).toHaveURL(/\/customer$/);
});
