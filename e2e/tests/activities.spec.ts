import process from 'node:process'
import { randomUUID } from 'node:crypto'

import { test, expect } from '@playwright/test'
import type { Browser, Page } from '@playwright/test'

import {
    activityCard,
    addActivity,
    createTrip,
    dayCard,
    expectNotReloaded,
    inviteAndJoin,
    markPage,
    registerAndLogin,
} from '../helpers/journey'

const baseURL = process.env.E2E_BASE_URL ?? 'https://transcendence-e2e-frontend-1'

interface TwoParticipants {
    ownerPage: Page
    memberPage: Page
    ownerUsername: string
    memberUsername: string
    tripId: string
    close: () => Promise<void>
}

// Two independent browser contexts: separate cookies, separate sockets.
async function openSharedTrip(browser: Browser): Promise<TwoParticipants> {
    const suffix = randomUUID()
    const ownerUsername = `itin-owner-${suffix}`
    const memberUsername = `itin-member-${suffix}`
    const tripTitle = `Itinerary E2E ${suffix.slice(0, 8)}`

    const ownerContext = await browser.newContext({ baseURL, ignoreHTTPSErrors: true })
    const memberContext = await browser.newContext({ baseURL, ignoreHTTPSErrors: true })

    const ownerPage = await ownerContext.newPage()
    const memberPage = await memberContext.newPage()

    await registerAndLogin(ownerPage, ownerUsername)
    await registerAndLogin(memberPage, memberUsername)

    const { workspaceUrl, tripId } = await createTrip(ownerPage, tripTitle)
    await inviteAndJoin(ownerPage, memberPage, memberUsername, tripTitle, workspaceUrl)

    // Both sides show the same empty itinerary before anything happens.
    await expect(dayCard(ownerPage, 1)).toBeVisible()
    await expect(dayCard(memberPage, 1)).toBeVisible()

    return {
        ownerPage,
        memberPage,
        ownerUsername,
        memberUsername,
        tripId,
        close: async () => {
            await ownerContext.close()
            await memberContext.close()
        },
    }
}

test('B sees A creating, updating and deleting an Activity without refreshing', async ({
    browser,
}) => {
    test.setTimeout(120_000)

    const s = await openSharedTrip(browser)

    try {
        const title = `Louvre ${randomUUID().slice(0, 8)}`
        const renamed = `${title} (renamed)`

        // From here on B must never reload.
        await markPage(s.memberPage)

        // --- create ---
        await addActivity(s.ownerPage, 1, title)
        await expect(
            activityCard(dayCard(s.memberPage, 1), title),
        ).toBeVisible()

        // --- update ---
        await activityCard(dayCard(s.ownerPage, 1), title)
            .getByRole('button', { name: 'Edit activity' })
            .click()

        const editDialog = s.ownerPage.getByRole('dialog', { name: 'Edit activity' })
        await editDialog.getByLabel('Activity title').fill(renamed)
        await editDialog.getByRole('button', { name: 'Save changes' }).click()
        await expect(editDialog).not.toBeVisible()

        const memberDay = dayCard(s.memberPage, 1)
        await expect(activityCard(memberDay, renamed)).toBeVisible()
        await expect(
            memberDay.getByRole('heading', { name: title, level: 4, exact: true }),
        ).toHaveCount(0)
        // The editor attribution comes from the committed event.
        await expect(
            activityCard(memberDay, renamed).getByText(
                `Updated by: ${s.ownerUsername}`,
            ),
        ).toBeVisible()

        // --- delete ---
        await activityCard(dayCard(s.ownerPage, 1), renamed)
            .getByRole('button', { name: 'Delete activity' })
            .click()

        const deleteDialog = s.ownerPage.getByRole('dialog', {
            name: 'Delete this activity?',
        })
        await deleteDialog
            .getByRole('button', { name: 'Delete activity', exact: true })
            .click()

        await expect(
            memberDay.getByRole('heading', { name: renamed, level: 4, exact: true }),
        ).toHaveCount(0)

        await expectNotReloaded(s.memberPage)
    } finally {
        await s.close()
    }
})

test('a stale edit cannot overwrite a newer Activity version', async ({
    browser,
}) => {
    test.setTimeout(120_000)

    const s = await openSharedTrip(browser)

    try {
        const title = `Museum ${randomUUID().slice(0, 8)}`
        const ownerTitle = `${title} by owner`
        const memberTitle = `${title} by member`

        await addActivity(s.ownerPage, 1, title)
        await expect(
            activityCard(dayCard(s.memberPage, 1), title),
        ).toBeVisible()

        // Both open the same Activity (both hold version 1).
        for (const page of [s.ownerPage, s.memberPage]) {
            await activityCard(dayCard(page, 1), title)
                .getByRole('button', { name: 'Edit activity' })
                .click()
        }

        const ownerDialog = s.ownerPage.getByRole('dialog', { name: 'Edit activity' })
        const memberDialog = s.memberPage.getByRole('dialog', { name: 'Edit activity' })

        // B starts a draft but does not save.
        await memberDialog.getByLabel('Activity title').fill(memberTitle)

        // A saves first -> version 2 is committed.
        await ownerDialog.getByLabel('Activity title').fill(ownerTitle)
        await ownerDialog.getByRole('button', { name: 'Save changes' }).click()
        await expect(ownerDialog).not.toBeVisible()

        // B is told about the conflict, keeps the draft, and cannot save it.
        await expect(memberDialog.getByRole('alert')).toContainText(
            'updated by someone else',
        )
        await expect(memberDialog.getByLabel('Activity title')).toHaveValue(memberTitle)
        await expect(
            memberDialog.getByRole('button', { name: 'Save changes' }),
        ).toBeDisabled()

        // The same stale write sent straight to the API is rejected too, and
        // the persisted data is still A's version 2.
        const listResponse = await s.ownerPage.request.get(
            `/api/trips/${s.tripId}/activities`,
        )
        const { activities } = (await listResponse.json()) as {
            activities: Array<{ id: string; title: string; version: number }>
        }
        const current = activities.find((a) => a.title === ownerTitle)
        expect(current?.version).toBe(2)

        const stale = await s.memberPage.request.patch(
            `/api/trips/${s.tripId}/activities/${current?.id}`,
            { data: { expectedVersion: 1, title: 'must not be saved' } },
        )
        expect(stale.status()).toBe(409)

        const after = await s.ownerPage.request.get(
            `/api/trips/${s.tripId}/activities/${current?.id}`,
        )
        const { activity } = (await after.json()) as {
            activity: { title: string; version: number }
        }
        expect(activity).toMatchObject({ title: ownerTitle, version: 2 })

        // B resolves the conflict explicitly and saves on top of version 2.
        await memberDialog
            .getByRole('button', { name: 'Discard my changes and use latest version' })
            .click()
        await expect(memberDialog.getByLabel('Activity title')).toHaveValue(ownerTitle)

        const resolved = `${ownerTitle} + member`
        await memberDialog.getByLabel('Activity title').fill(resolved)
        await memberDialog.getByRole('button', { name: 'Save changes' }).click()
        await expect(memberDialog).not.toBeVisible()

        // A sees B's version 3 without refreshing.
        await expect(
            activityCard(dayCard(s.ownerPage, 1), resolved),
        ).toBeVisible()
    } finally {
        await s.close()
    }
})
