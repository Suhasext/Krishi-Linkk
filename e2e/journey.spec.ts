import { expect, test, type Browser, type Page } from '@playwright/test';

const PASSWORD = 'DemoPass123!';

/** A date `days` from today as YYYY-MM-DD. */
function isoDate(days: number): string {
  const date = new Date(Date.now() + days * 24 * 60 * 60 * 1000);
  return date.toISOString().slice(0, 10);
}

async function signIn(page: Page, email: string): Promise<void> {
  await page.goto('/sign-in');
  await page.getByLabel(/Email or phone number/).fill(email);
  await page.getByLabel(/^Password/).fill(PASSWORD);
  await page.getByRole('button', { name: 'Sign in' }).click();
}

async function newEnglishPage(browser: Browser): Promise<Page> {
  const context = await browser.newContext({ locale: 'en-IN' });
  // Kannada is the default language. The journey runs in English so labels are easy to target.
  await context.addInitScript(() => window.localStorage.setItem('krishilink.locale', 'en-IN'));
  return context.newPage();
}

test('farmer publishes, worker applies, farmer accepts and confirms, booking is on the calendar', async ({
  browser,
}) => {
  const title = `E2E coffee picking ${Date.now()}`;
  const farmer = await newEnglishPage(browser);
  const worker = await newEnglishPage(browser);

  // 1. The farmer publishes a coffee request through the five-step form.
  await signIn(farmer, 'farmer.demo@krishilink.local');
  await expect(farmer.getByRole('heading', { level: 1, name: 'My work requests' })).toBeVisible();
  await farmer.getByRole('link', { name: 'New work request' }).first().click();

  await farmer.getByLabel('Title').fill(title);
  await farmer.getByLabel(/^Crop/).selectOption('coffee');
  await farmer.getByLabel(/^Task/).selectOption('picking');
  await farmer.getByRole('button', { name: 'Next' }).click();

  await farmer.getByLabel('First day').fill(isoDate(30));
  await farmer.getByLabel('Last day').fill(isoDate(31));
  await farmer.getByRole('button', { name: 'Next' }).click();

  await farmer
    .getByLabel('Nearest town or taluk')
    .selectOption({ label: 'Mudigere (Chikkamagaluru)' });
  await farmer.getByRole('button', { name: 'Next' }).click();

  await farmer.getByLabel('Workers needed').fill('2');
  await farmer.getByLabel('Wage amount (INR)').fill('650');
  await farmer.getByRole('button', { name: 'Next' }).click();

  await farmer.getByLabel('Site notes').fill('Meet at the estate gate. Water is provided.');
  await farmer.getByLabel('Safety notes').fill('Wear closed shoes and watch for snakes.');
  await farmer.getByRole('button', { name: 'Publish', exact: true }).click();

  await expect(farmer.getByRole('heading', { level: 1, name: title })).toBeVisible();
  await expect(farmer.getByText('Published').first()).toBeVisible();
  const requestUrl = farmer.url();

  // 2. A nearby worker finds the request within the default 15 km radius and applies.
  await signIn(worker, 'worker.demo@krishilink.local');
  await expect(worker.getByRole('heading', { level: 1, name: 'Find work' })).toBeVisible();
  await worker.getByRole('link', { name: title }).click();
  await worker.getByRole('button', { name: 'Apply' }).click();
  await expect(worker.getByText('Your application was sent.').first()).toBeVisible();
  await expect(worker.getByText('Pending').first()).toBeVisible();

  // 3. The farmer sees the pending application, accepts it and confirms the booking.
  await farmer.goto(requestUrl);
  await expect(farmer.getByRole('heading', { name: 'Applications and invitations' })).toBeVisible();
  await farmer.getByRole('button', { name: 'Accept', exact: true }).click();
  await farmer.getByRole('button', { name: 'Confirm booking' }).click();
  await expect(farmer.getByText('The booking is confirmed.').first()).toBeVisible();
  await expect(farmer.getByText('1 of 2 confirmed').first()).toBeVisible();

  // 4. The booking appears on both calendars, with a status label and the correct dates.
  await worker.goto('/calendar');
  await expect(worker.getByRole('heading', { level: 1, name: 'Calendar' })).toBeVisible();
  const entry = worker.getByTestId('calendar-entry').filter({ hasText: title }).first();
  await expect(entry).toBeVisible();
  await expect(entry).toContainText('Confirmed');
  await expect(entry).toContainText('Booking');
  await expect(entry).toContainText('08:00 - 16:00');

  await farmer.goto('/calendar');
  await expect(
    farmer
      .getByTestId('calendar-entry')
      .filter({ hasText: title })
      .filter({ hasText: 'Booking' })
      .first(),
  ).toBeVisible();

  await farmer.context().close();
  await worker.context().close();
});
