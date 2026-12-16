import { expect } from '@playwright/test'
import type { Locator, Page } from '@playwright/test'

export const password = 'example-password'

// Register, sign in and land on /home. Same UI flow as the existing specs.
export async function registerAndLogin(
    page: Page,
    username: string,
): Promise<void> {
    await page.goto('/register')

    await page
        .getByLabel('Email', { exact: true })
        .fill(`${username}@example.com`)
    await page.getByLabel('Username', { exact: true }).fill(username)
    await page.getByLabel('Password', { exact: true }).fill(password)
    await page.getByLabel('Confirm password', { exact: true }).fill(password)
    await page.getByRole('button', { name: 'Create account', exact: true }).click()

    await expect(page.getByText('Account created. Please sign in.')).toBeVisible()

    await page.getByRole('button', { name: 'Sign in', exact: true }).click()
    await expect(page).toHaveURL(/\/login$/)

    // Wait for the login form to replace the registration form.
    await expect(
        page.getByRole('heading', { name: 'Welcome back' }),
    ).toBeVisible()

    await page.getByLabel('Email', { exact: true }).fill(`${username}@example.com`)
    await page.getByLabel('Password', { exact: true }).fill(password)

    const loginResponse = page.waitForResponse(
        (response) =>
            response.url().endsWith('/api/auth/login') &&
            response.request().method() === 'POST',
    )
    await page.getByRole('button', { name: 'Sign in', exact: true }).click()
    expect((await loginResponse).status()).toBe(200)

    await expect(page).toHaveURL(/\/home$/)
}

export function formatDate(date: Date): string {
    const year = date.getFullYear()
    const month = String(date.getMonth() + 1).padStart(2, '0')
    const day = String(date.getDate()).padStart(2, '0')

    return `${year}-${month}-${day}`
}

// Create a two-day Trip from /home and return its Workspace URL and ID.
export async function createTrip(
    page: Page,
    title: string,
): Promise<{ workspaceUrl: string; tripId: string }> {
    await page.getByRole('link', { name: 'Create trip' }).click()

    const start = new Date()
    start.setDate(start.getDate() + 14)
    const end = new Date(start)
    end.setDate(end.getDate() + 1)

    await page.getByLabel('Trip title', { exact: true }).fill(title)
    await page.getByLabel('Trip destination', { exact: true }).fill('Paris')
    await page.getByLabel('Start date', { exact: true }).fill(formatDate(start))
    await page.getByLabel('End date', { exact: true }).fill(formatDate(end))
    await page.getByRole('button', { name: 'Create trip', exact: true }).click()

    await expect(page).toHaveURL(/\/trips\/[0-9a-f-]+$/)

    const workspaceUrl = page.url()
    const tripId = new URL(workspaceUrl).pathname.split('/').pop()
    if (!tripId) throw new Error('Missing Trip ID')

    return { workspaceUrl, tripId }
}

// Owner invites `memberUsername`; the member accepts and opens the Workspace.
export async function inviteAndJoin(
    ownerPage: Page,
    memberPage: Page,
    memberUsername: string,
    tripTitle: string,
    workspaceUrl: string,
): Promise<void> {
    await ownerPage.getByRole('link', { name: 'Members', exact: true }).click()
    await ownerPage.getByRole('button', { name: 'Invite member' }).click()

    const inviteDialog = ownerPage.getByRole('dialog', { name: 'Invite a member' })
    await inviteDialog.getByLabel('Username', { exact: true }).fill(memberUsername)
    await inviteDialog.getByRole('button', { name: 'Invite member' }).click()
    await expect(inviteDialog.getByText('Invitation sent.')).toBeVisible()
    await inviteDialog.getByRole('button', { name: 'Cancel', exact: true }).click()
    await expect(inviteDialog).not.toBeVisible()

    await memberPage.reload()

    // Open the pending invitations dropdown.
    await memberPage.getByRole('button', {
        name: /Pending invitations/i,
    }).click()

    await memberPage.getByRole('button', {
        name: 'Accept',
        exact: true,
    }).click()

    await expect(
        memberPage.getByRole('link', { name: tripTitle, exact: true }),
    ).toBeVisible()

    await ownerPage.getByRole('link', { name: 'Itinerary', exact: true }).click()
    await memberPage.goto(workspaceUrl)
}

// The itinerary card of one Day (the <li> that holds the "Day N" heading).
export function dayCard(page: Page, dayNumber: number): Locator {
    return page
        .getByRole('heading', { name: `Day ${dayNumber}`, exact: true })
        .locator('xpath=ancestor::li[1]')
}

// The card of one Activity inside a Day card.
export function activityCard(day: Locator, title: string): Locator {
    return day
        .getByRole('heading', { name: title, level: 4, exact: true })
        .locator('xpath=ancestor::li[1]')
}

// Add an Activity through the real UI.
export async function addActivity(
    page: Page,
    dayNumber: number,
    title: string,
    startTime = '09:00',
): Promise<void> {
    await dayCard(page, dayNumber)
        .getByRole('button', { name: 'Add activity', exact: true })
        .click()

    const dialog = page.getByRole('dialog', { name: 'Add activity' })
    await dialog.getByLabel('Activity title').fill(title)
    await dialog.getByLabel('Start time').fill(startTime)
    await dialog.getByRole('button', { name: 'Add activity', exact: true }).click()

    await expect(dialog).not.toBeVisible()
    await expect(
        activityCard(dayCard(page, dayNumber), title),
    ).toBeVisible()
}

// Mark the page so a later full reload can be detected.
export async function markPage(page: Page): Promise<void> {
    await page.evaluate(() => {
        ; (window as unknown as { __e2eAlive?: boolean }).__e2eAlive = true
    })
}

export async function expectNotReloaded(page: Page): Promise<void> {
    const alive = await page.evaluate(
        () => (window as unknown as { __e2eAlive?: boolean }).__e2eAlive,
    )
    expect(alive, 'the page must not have been reloaded').toBe(true)
}
