import { randomUUID } from "node:crypto";
import { test, expect } from "@playwright/test";
import type { Page } from "@playwright/test";

const password = "example-password";
const baseURL =
  process.env.E2E_BASE_URL ?? "https://transcendence-e2e-frontend-1";

async function registerAndLogin(page: Page, username: string): Promise<void> {
  await page.goto("/register");

  await page
    .getByLabel("Email", { exact: true })
    .fill(`${username}@example.com`);
  await page.getByLabel("Username", { exact: true }).fill(username);
  await page.getByLabel("Password", { exact: true }).fill(password);
  await page.getByLabel("Confirm password", { exact: true }).fill(password);

  await page
    .getByRole("button", {
      name: "Create account",
      exact: true,
    })
    .click();

  await expect(
    page.getByText("Account created. Please sign in."),
  ).toBeVisible();

  // Navigate to Login and wait for the page to render.
  await page
    .getByRole("button", {
      name: "Sign in",
      exact: true,
    })
    .click();

  await expect(page).toHaveURL(/\/login$/);

  await expect(
    page.getByRole("heading", { name: "Welcome back" }),
  ).toBeVisible();

  // Fill the Login form, not the previous Register form.
  const emailInput = page.getByLabel("Email", { exact: true });

  await emailInput.fill(`${username}@example.com`);

  await expect(emailInput).toHaveValue(`${username}@example.com`);

  await page.getByLabel("Password", { exact: true }).fill(password);

  // Wait for the real Login API response.
  const loginResponsePromise = page.waitForResponse(
    (response) =>
      response.url().endsWith("/api/auth/login") &&
      response.request().method() === "POST",
  );

  await page
    .getByRole("button", {
      name: "Sign in",
      exact: true,
    })
    .click();

  const loginResponse = await loginResponsePromise;
  expect(loginResponse.status()).toBe(200);

  await expect(page).toHaveURL(/\/home$/);
}

function formatDate(date: Date): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");

  return `${year}-${month}-${day}`;
}

async function openProposal(page: Page, title: string) {
  const section = page
    .getByRole("heading", {
      name: "Proposals",
      exact: true,
    })
    .locator("xpath=ancestor::section[1]");

  const proposalItem = section
    .getByRole("heading", {
      name: title,
      exact: true,
    })
    .locator("xpath=ancestor::li[1]");

  await proposalItem
    .getByRole("button", {
      name: "View details",
    })
    .click();

  const detail = page.getByRole("dialog", {
    name: "Proposal details",
  });

  await expect(detail).toBeVisible();
  return detail;
}

test("validates the complete Proposal lifecycle across Trip members", async ({
  browser,
}) => {
  test.setTimeout(120000);

  const suffix = randomUUID();
  const ownerUsername = `adopt-owner-${suffix}`;
  const memberUsername = `adopt-member-${suffix}`;

  const tripTitle = `Adoption E2E ${suffix.slice(0, 8)}`;
  const proposalTitle = `Visit Louvre ${suffix.slice(0, 8)}`;

  const ownerContext = await browser.newContext({
    baseURL,
    ignoreHTTPSErrors: true,
  });

  const memberContext = await browser.newContext({
    baseURL,
    ignoreHTTPSErrors: true,
  });

  try {
    const ownerPage = await ownerContext.newPage();
    const memberPage = await memberContext.newPage();

    // Register two independent users.
    await registerAndLogin(ownerPage, ownerUsername);
    await registerAndLogin(memberPage, memberUsername);

    // Create a Trip with future itinerary days.
    await ownerPage
      .getByRole("link", {
        name: "Create trip",
      })
      .click();

    const startDate = new Date();
    startDate.setDate(startDate.getDate() + 14);

    const endDate = new Date(startDate);
    endDate.setDate(endDate.getDate() + 1);

    await ownerPage
      .getByLabel("Trip title", {
        exact: true,
      })
      .fill(tripTitle);

    await ownerPage
      .getByLabel("Trip destination", {
        exact: true,
      })
      .fill("Paris");

    await ownerPage
      .getByLabel("Start date", {
        exact: true,
      })
      .fill(formatDate(startDate));

    await ownerPage
      .getByLabel("End date", {
        exact: true,
      })
      .fill(formatDate(endDate));

    await ownerPage
      .getByRole("button", {
        name: "Create trip",
        exact: true,
      })
      .click();

    await expect(ownerPage).toHaveURL(/\/trips\/[0-9a-f-]+$/);

    const workspaceUrl = ownerPage.url();
    const tripId = new URL(workspaceUrl).pathname.split("/").pop();

    if (!tripId) throw new Error("Missing Trip ID");

    await ownerPage.getByRole("link", { name: "Members", exact: true }).click();
    // Invite the second user.
    await ownerPage
      .getByRole("button", {
        name: "Invite member",
      })
      .click();

    const inviteDialog = ownerPage.getByRole("dialog", {
      name: "Invite a member",
    });

    await inviteDialog
      .getByLabel("Username", {
        exact: true,
      })
      .fill(memberUsername);

    await inviteDialog
      .getByRole("button", {
        name: "Invite member",
      })
      .click();

    await expect(inviteDialog.getByText("Invitation sent.")).toBeVisible();
    await inviteDialog
      .getByRole("button", {
        name: "Cancel",
        exact: true,
      })
      .click();

    await expect(inviteDialog).not.toBeVisible();
    // Member accepts the invitation.
    await memberPage.reload();

    // Open the pending invitations dropdown.
    await memberPage
      .getByRole("button", {
        name: /Pending invitations/i,
      })
      .click();

    await memberPage
      .getByRole("button", {
        name: "Accept",
        exact: true,
      })
      .click();

    await expect(
      memberPage.getByRole("link", {
        name: tripTitle,
        exact: true,
      }),
    ).toBeVisible();

    await ownerPage.getByRole("link", { name: "Proposals", exact: true }).click();
    await memberPage.goto(workspaceUrl);

    // Keep the itinerary mounted while the member votes in the Proposals tab.
    const memberItinerary = await memberContext.newPage();
    await memberItinerary.goto(workspaceUrl);
    const memberDay = memberItinerary
      .getByRole("heading", { name: "Day 1", exact: true })
      .locator("xpath=ancestor::li[1]");
    await expect(memberDay).toBeVisible();
    await memberPage.getByRole("link", { name: "Proposals", exact: true }).click();

    await expect(
      memberPage.getByText("No proposals yet", {
        exact: true,
      }),
    ).toBeVisible();

    // Detect any unintended full-page reload.
    for (const page of [ownerPage, memberPage]) {
      await page.evaluate(() => {
        document.documentElement.dataset.proposalRealtime = "active";
      });
    }

    // Owner creates a Proposal.
    await ownerPage
      .getByRole("button", {
        name: "Create proposal",
        exact: true,
      })
      .click();

    const createDialog = ownerPage.getByRole("dialog", {
      name: "Create a proposal",
    });

    await createDialog.getByLabel("Proposal title").fill(proposalTitle);

    await createDialog
      .getByRole("button", {
        name: "Create proposal",
      })
      .click();

    await expect(
      ownerPage.getByRole("heading", {
        name: proposalTitle,
        exact: true,
      }),
    ).toBeVisible();

    await expect(
      memberPage.getByRole("heading", {
        name: proposalTitle,
        exact: true,
      }),
    ).toBeVisible();
    // Owner casts the first AGREE vote.
    const ownerDetail = await openProposal(ownerPage, proposalTitle);

    await ownerDetail
      .getByRole("button", {
        name: "Vote agree",
      })
      .click();

    await expect(
      ownerDetail.getByRole("button", {
        name: "Vote agree",
      }),
    ).toHaveAttribute("aria-pressed", "true");

    // Member sees the owner's vote without reloading.
    const memberDetail = await openProposal(memberPage, proposalTitle);

    await expect(
      memberDetail
        .getByText("Agree", { exact: true })
        .locator("..")
        .locator("dd"),
    ).toHaveText("1");

    // Owner's vote must not become the Member's personal vote.
    await expect(
      memberDetail.getByRole("button", {
        name: "Vote agree",
      }),
    ).toHaveAttribute("aria-pressed", "false");

    // Member votes AGREE.
    await memberDetail
      .getByRole("button", {
        name: "Vote agree",
      })
      .click();

    await expect(
      memberDetail.getByRole("button", {
        name: "Vote agree",
      }),
    ).toHaveAttribute("aria-pressed", "true");

    // Owner's already-open detail updates automatically.
    await expect(
      ownerDetail.getByRole("button", {
        name: "Adopt proposal",
      }),
    ).toBeEnabled();

    await memberDetail
      .locator("header")
      .getByRole("button", {
        name: "Close",
        exact: true,
      })
      .click();

    const readyDetail = ownerDetail;

    const openAdoptButton = readyDetail.getByRole("button", {
      name: "Adopt proposal",
    });

    await expect(openAdoptButton).toBeEnabled();
    await openAdoptButton.click();

    const adoptDialog = ownerPage.getByRole("dialog", {
      name: "Adopt proposal",
    });

    await expect(adoptDialog).toBeVisible();

    // Validate that a Day is required.
    await adoptDialog
      .getByRole("button", {
        name: "Adopt proposal",
      })
      .click();

    await expect(
      adoptDialog.getByText("Select an itinerary day."),
    ).toBeVisible();

    // Fill the Activity schedule.
    await adoptDialog
      .getByLabel("Day", {
        exact: true,
      })
      .selectOption({ index: 1 });

    await adoptDialog.getByLabel("Start time").fill("10:00");

    await adoptDialog.getByLabel("End time (optional)").fill("12:00");

    // Submit to the real Adoption backend.
    await adoptDialog
      .getByRole("button", {
        name: "Adopt proposal",
      })
      .click();

    await expect(
      ownerPage.getByText(`Adopted activity: ${proposalTitle}`),
    ).toBeVisible();

    // The adopted Activity appears in Day 1 without reload.
    await ownerPage.getByRole("link", { name: "Itinerary", exact: true }).click();
    const dayOne = ownerPage
      .getByRole("heading", {
        name: "Day 1",
        exact: true,
      })
      .locator("xpath=ancestor::li[1]");

    await expect(
      dayOne.getByRole("heading", {
        name: proposalTitle,
        exact: true,
      }),
    ).toBeVisible();

    // The member receives the adopted Activity without navigating or reloading.

    await expect(
      memberDay.getByRole("heading", {
        name: proposalTitle,
        level: 4,
        exact: true,
      }),
    ).toBeVisible();

    const memberProposalSection = memberPage
      .getByRole("heading", {
        name: "Proposals",
        exact: true,
      })
      .locator("xpath=ancestor::section[1]");

    await expect(
      memberProposalSection.getByText("Accepted", {
        exact: true,
      }),
    ).toBeVisible();

    // Neither page needed a reload for realtime synchronization.
    for (const page of [ownerPage, memberPage]) {
      expect(
        await page.evaluate(
          () => document.documentElement.dataset.proposalRealtime,
        ),
      ).toBe("active");
    }

    await ownerPage.reload();

    const persistedDay = ownerPage
      .getByRole("heading", {
        name: "Day 1",
        exact: true,
      })
      .locator("xpath=ancestor::li[1]");

    await expect(
      persistedDay.getByRole("heading", {
        name: proposalTitle,
        exact: true,
      }),
    ).toBeVisible();

    await ownerPage.getByRole("link", { name: "Proposals", exact: true }).click();
    const proposalSection = ownerPage
      .getByRole("heading", {
        name: "Proposals",
        exact: true,
      })
      .locator("xpath=ancestor::section[1]");

    await expect(
      proposalSection.getByText("Accepted", {
        exact: true,
      }),
    ).toBeVisible();

    // An ACCEPTED Proposal cannot be adopted again.
    const acceptedDetail = await openProposal(ownerPage, proposalTitle);

    await expect(
      acceptedDetail.getByRole("button", {
        name: "Adopt proposal",
      }),
    ).toBeDisabled();

    // Verify one linked Activity using the real REST API.
    const proposalsResponse = await ownerPage.request.get(
      `/api/trips/${tripId}/proposals`,
    );

    expect(proposalsResponse.ok()).toBe(true);

    const proposalData = (await proposalsResponse.json()) as {
      proposals: Array<{
        id: string;
        title: string;
        status: string;
      }>;
    };

    const savedProposal = proposalData.proposals.find(
      (proposal) => proposal.title === proposalTitle,
    );

    if (!savedProposal) {
      throw new Error("Missing saved Proposal");
    }

    expect(savedProposal.status).toBe("ACCEPTED");

    const activitiesResponse = await ownerPage.request.get(
      `/api/trips/${tripId}/activities`,
    );

    expect(activitiesResponse.ok()).toBe(true);

    const activityData = (await activitiesResponse.json()) as {
      activities: Array<{
        id: string;
        title: string;
        proposalId: string | null;
        itineraryDayId: string;
      }>;
    };

    const linkedActivities = activityData.activities.filter(
      (activity) => activity.proposalId === savedProposal?.id,
    );

    expect(linkedActivities).toHaveLength(1);
    expect(linkedActivities[0].title).toBe(proposalTitle);

    // Close the Proposal detail dialog before deleting the Activity.
    await acceptedDetail
      .locator("header")
      .getByRole("button", {
        name: "Close",
        exact: true,
      })
      .click();

    await expect(acceptedDetail).not.toBeVisible();

    // Find the adopted Activity inside Day 1.
    await ownerPage.getByRole("link", { name: "Itinerary", exact: true }).click();
    const activityItem = persistedDay
      .getByRole("heading", {
        name: proposalTitle,
        level: 4,
        exact: true,
      })
      .locator("xpath=ancestor::li[1]");

    await activityItem
      .getByRole("button", {
        name: "Delete activity",
        exact: true,
      })
      .click();

    const deleteDialog = ownerPage.getByRole("dialog", {
      name: "Delete this activity?",
    });

    await expect(deleteDialog).toBeVisible();

    await deleteDialog
      .getByRole("button", {
        name: "Delete activity",
        exact: true,
      })
      .click();

    // The Activity disappears without a page reload.
    await expect(
      persistedDay.getByRole("heading", {
        name: proposalTitle,
        level: 4,
        exact: true,
      }),
    ).toHaveCount(0);

    await ownerPage.getByRole("link", { name: "Proposals", exact: true }).click();
    // The Proposal list refreshes to PENDING.
    await expect(
      proposalSection.getByText("Pending", {
        exact: true,
      }),
    ).toBeVisible();

    await expect(
      proposalSection.getByText("Accepted", {
        exact: true,
      }),
    ).toHaveCount(0);

    // The member receives the Activity deletion.
    await expect(
      memberDay.getByRole("heading", {
        name: proposalTitle,
        level: 4,
        exact: true,
      }),
    ).toHaveCount(0);

    // The member also receives the Proposal reopening.
    await expect(
      memberProposalSection.getByText("Pending", {
        exact: true,
      }),
    ).toBeVisible();

    await expect(
      memberProposalSection.getByText("Accepted", {
        exact: true,
      }),
    ).toHaveCount(0);

    const memberReopenedDetail = await openProposal(memberPage, proposalTitle);

    // The member's original vote is preserved.
    await expect(
      memberReopenedDetail.getByRole("button", {
        name: "Vote agree",
      }),
    ).toHaveAttribute("aria-pressed", "true");

    await expect(
      memberReopenedDetail.getByRole("button", {
        name: "Adopt proposal",
        exact: true,
      }),
    ).toBeEnabled();

    // The member has never reloaded since joining the Workspace.
    expect(
      await memberPage.evaluate(
        () => document.documentElement.dataset.proposalRealtime,
      ),
    ).toBe("active");

    // Verify persisted Proposal status and preserved votes.
    const reopenedResponse = await ownerPage.request.get(
      `/api/trips/${tripId}/proposals/${savedProposal?.id}`,
    );

    expect(reopenedResponse.ok()).toBe(true);

    const reopenedData = await reopenedResponse.json();

    expect(reopenedData.proposal.status).toBe("PENDING");
    expect(reopenedData.proposal.voteSummary.agreeCount).toBe(2);
    expect(reopenedData.proposal.voteSummary.canAdopt).toBe(true);

    // Verify the linked Activity was removed from the database.
    const remainingResponse = await ownerPage.request.get(
      `/api/trips/${tripId}/activities`,
    );

    expect(remainingResponse.ok()).toBe(true);

    const remainingData = (await remainingResponse.json()) as {
      activities: Array<{ proposalId: string | null }>;
    };

    const remainingLinked = remainingData.activities.filter(
      (activity) => activity.proposalId === savedProposal?.id,
    );

    expect(remainingLinked).toHaveLength(0);

    // The reopened Proposal can be adopted again.
    const reopenedDetail = await openProposal(ownerPage, proposalTitle);

    await expect(
      reopenedDetail.getByRole("button", {
        name: "Adopt proposal",
        exact: true,
      }),
    ).toBeEnabled();

    // Change the Member's existing vote from AGREE to REJECT.
    await memberReopenedDetail
      .getByRole("button", { name: "Vote reject" })
      .click();

    await expect(
      memberReopenedDetail.getByRole("button", {
        name: "Vote reject",
      }),
    ).toHaveAttribute("aria-pressed", "true");

    // The Owner loses adoption eligibility without reloading.
    await expect(
      reopenedDetail.getByRole("button", {
        name: "Adopt proposal",
        exact: true,
      }),
    ).toBeDisabled();

    await expect(
      reopenedDetail
        .getByText("Agree", { exact: true })
        .locator("..")
        .locator("dd"),
    ).toHaveText("1");

    await expect(
      reopenedDetail
        .getByText("Reject", { exact: true })
        .locator("..")
        .locator("dd"),
    ).toHaveText("1");

    // The Owner's personal vote must remain unchanged.
    await expect(
      reopenedDetail.getByRole("button", {
        name: "Vote agree",
      }),
    ).toHaveAttribute("aria-pressed", "true");

    const proposalUrl = `/api/trips/${tripId}/proposals/${savedProposal.id}`;

    const adoptionInput = {
      itineraryDayId: linkedActivities[0].itineraryDayId,
      title: proposalTitle,
      startTime: "10:00",
      endTime: "12:00",
    };

    // Bypass the disabled UI to verify backend enforcement.
    const rejectedAdoption = await ownerPage.request.post(
      `${proposalUrl}/adopt`,
      { data: adoptionInput },
    );

    expect(rejectedAdoption.status()).toBe(409);

    expect(await rejectedAdoption.json()).toMatchObject({
      error: {
        code: "PROPOSAL_MAJORITY_LOST",
      },
    });

    // A failed Adoption must not change Proposal status.
    const rejectedState = await ownerPage.request.get(proposalUrl);

    expect(rejectedState.ok()).toBe(true);

    expect(await rejectedState.json()).toMatchObject({
      proposal: {
        status: "PENDING",
        voteSummary: {
          agreeCount: 1,
          rejectCount: 1,
          pendingCount: 0,
          participantCount: 2,
          requiredAgreeCount: 2,
          canAdopt: false,
        },
      },
    });

    // A failed Adoption must not create an Activity.
    const rejectedActivities = await ownerPage.request.get(
      `/api/trips/${tripId}/activities`,
    );

    expect(rejectedActivities.ok()).toBe(true);

    expect((await rejectedActivities.json()).activities).toHaveLength(0);

    // Restore the original majority.
    await memberReopenedDetail
      .getByRole("button", { name: "Vote agree" })
      .click();

    await expect(
      memberReopenedDetail.getByRole("button", {
        name: "Vote agree",
      }),
    ).toHaveAttribute("aria-pressed", "true");

    await expect(
      reopenedDetail.getByRole("button", {
        name: "Adopt proposal",
        exact: true,
      }),
    ).toBeEnabled();

    await expect(
      reopenedDetail
        .getByText("Agree", { exact: true })
        .locator("..")
        .locator("dd"),
    ).toHaveText("2");

    // Close the Member's Proposal detail before leaving.
    await memberReopenedDetail
      .locator("header")
      .getByRole("button", {
        name: "Close",
        exact: true,
      })
      .click();

    await expect(memberReopenedDetail).not.toBeVisible();

    await memberItinerary.close();
    await memberPage.getByRole("link", { name: "Members", exact: true }).click();
    // Leave the Trip through the real membership UI.
    await memberPage
      .getByRole("button", {
        name: "Leave trip",
        exact: true,
      })
      .click();

    const leaveDialog = memberPage.getByRole("dialog", {
      name: "Leave this trip?",
    });

    await expect(leaveDialog).toBeVisible();

    await leaveDialog
      .getByRole("button", {
        name: "Leave trip",
        exact: true,
      })
      .click();

    await expect(memberPage).toHaveURL(/\/home$/);

    // A departed Member can no longer read the Proposal.
    const formerMemberResponse = await memberPage.request.get(proposalUrl);

    expect(formerMemberResponse.status()).toBe(404);

    expect(await formerMemberResponse.json()).toMatchObject({
      error: {
        code: "TRIP_NOT_FOUND",
      },
    });

    // A departed Member can no longer change their vote.
    const formerMemberVote = await memberPage.request.put(
      `${proposalUrl}/vote`,
      {
        data: {
          decision: "REJECT",
        },
      },
    );

    expect(formerMemberVote.status()).toBe(404);

    // Only current Trip members count toward the majority.
    const membershipState = await ownerPage.request.get(proposalUrl);

    expect(membershipState.ok()).toBe(true);

    expect(await membershipState.json()).toMatchObject({
      proposal: {
        status: "PENDING",
        currentUserDecision: "AGREE",
        voteSummary: {
          agreeCount: 1,
          rejectCount: 0,
          pendingCount: 0,
          participantCount: 1,
          requiredAgreeCount: 1,
          canAdopt: true,
        },
      },
    });

    // Reload to obtain the current membership snapshot.
    await ownerPage.reload();

    const ownerAfterLeaveDetail = await openProposal(ownerPage, proposalTitle);

    await expect(
      ownerAfterLeaveDetail
        .getByText("Agree", { exact: true })
        .locator("..")
        .locator("dd"),
    ).toHaveText("1");

    await expect(
      ownerAfterLeaveDetail.getByRole("button", {
        name: "Adopt proposal",
        exact: true,
      }),
    ).toBeEnabled();

    // Adopt the reopened Proposal again.
    await ownerAfterLeaveDetail
      .getByRole("button", {
        name: "Adopt proposal",
        exact: true,
      })
      .click();

    const readoptDialog = ownerPage.getByRole("dialog", {
      name: "Adopt proposal",
    });

    await expect(readoptDialog).toBeVisible();

    await readoptDialog
      .getByLabel("Day", { exact: true })
      .selectOption(adoptionInput.itineraryDayId);

    await readoptDialog.getByLabel("Start time").fill(adoptionInput.startTime);

    await readoptDialog
      .getByLabel("End time (optional)")
      .fill(adoptionInput.endTime);

    await readoptDialog
      .getByRole("button", {
        name: "Adopt proposal",
        exact: true,
      })
      .click();

    await expect(
      ownerPage.getByText(`Adopted activity: ${proposalTitle}`),
    ).toBeVisible();

    await ownerPage.getByRole("link", { name: "Itinerary", exact: true }).click();
    // Verify the new Activity appears exactly once in the itinerary.
    await expect(
      ownerPage
        .getByRole("heading", {
          name: "Day 1",
          exact: true,
        })
        .locator("xpath=ancestor::li[1]")
        .getByRole("heading", {
          name: proposalTitle,
          level: 4,
          exact: true,
        }),
    ).toHaveCount(1);

    // Verify the final persisted Proposal state.
    const finalProposal = await ownerPage.request.get(proposalUrl);

    expect(finalProposal.ok()).toBe(true);

    expect(await finalProposal.json()).toMatchObject({
      proposal: {
        id: savedProposal.id,
        status: "ACCEPTED",
        currentUserDecision: "AGREE",
        voteSummary: {
          agreeCount: 1,
          participantCount: 1,
          canAdopt: false,
        },
      },
    });

    // Exactly one new Activity must exist.
    const finalActivities = await ownerPage.request.get(
      `/api/trips/${tripId}/activities`,
    );

    expect(finalActivities.ok()).toBe(true);

    const finalActivityData = (await finalActivities.json()) as {
      activities: Array<{
        id: string;
        title: string;
        proposalId: string | null;
      }>;
    };

    expect(finalActivityData.activities).toHaveLength(1);

    expect(finalActivityData.activities[0]).toMatchObject({
      title: proposalTitle,
      proposalId: savedProposal.id,
    });

    // The deleted Activity must not have been restored.
    expect(finalActivityData.activities[0].id).not.toBe(linkedActivities[0].id);
  } finally {
    await ownerContext.close();
    await memberContext.close();
  }
});
