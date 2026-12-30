# Gym signup, membership access, and plan payments

Replace the `MEMBER_SIGNUP` environment flag with four saved switches in the existing admin-only System Settings page. Apply changes to subsequent requests without a restart. Separate account creation, monthly membership, assignment access, and trainer choice.

## Policy for implementation

| Switch | Fresh install default | Behavior |
| --- | --- | --- |
| Allow member self-signup | On | Visitors can create member accounts. Turning it off closes public registration. Admins and trainers can create members in either mode. |
| Allow app access before membership payment | On | Members without an active membership can use non-plan features, including moves, blog, chat, and body tracking. When off, they can use only their own account Settings and authentication. |
| Include assigned plans in membership | On | An active membership covers assigned workout, diet, and supplement plans. When off, each assignment also requires its own recorded payment. |
| Let members choose a trainer at signup | On | Public signup offers active trainers and “Let the gym choose.” When off, signups go into the existing unassigned queue. |

Apply payment rules to all members, whether they signed up themselves or were created by staff. Apply the same rules when a membership expires. The trainer-choice switch affects new self-signups only. An admin can still assign a trainer, and eligible trainers can still claim members from the unassigned queue.

| Monthly membership | Access before payment | Price policy | What the member can use |
| --- | --- | --- | --- |
| Inactive or expired | Off | Either | Account Settings only. |
| Inactive or expired | On | Either | Account Settings and non-plan features. Plan pages can show membership status. |
| Active | Either | Included | Non-plan features and the member’s assigned plan content. |
| Active | Either | Separate | Non-plan features and content for assignments with a recorded fee payment. Other assignments show their payment or pricing status. |

Use the existing monthly membership dates and extension action. Treat the separate plan fee as an add-on to an active membership. Preserve a recorded assignment payment through membership expiry, renewal, and changes to the plan switch. When the gym switches to separate fees, unpaid assignments need a quote and a recorded payment. An existing assignment with no quote shows “Awaiting price.” Staff can quote it in place. Switching back to included makes active membership sufficient again.

Use the current front-desk payment workflow for this release. Admin or accounting records the money received. There is no checkout or payment processor in the app today. The role rule above changes staff intake from admin/accounting to admin/trainer. Accounting keeps its membership and payment responsibilities.

## Foundation · land first

Own `apps/branding/models.py`, its next migration, `apps/branding/serializers.py`, `apps/branding/views.py`, `gym_backend/urls.py`, `front/src/api/config.js`, `front/src/context/ConfigContext.jsx`, and the System Settings page and form. Reserve the public config view changes in `apps/accounts/views.py` for this change.

- Add typed Boolean fields on the existing `GymBranding` singleton using `self_signup_enabled`, `allow_unpaid_feature_access`, `plans_included_in_membership`, and `member_chooses_trainer`. Use the existing singleton read/update pattern. An admin-only `GET/PATCH /api/config/membership-policy/` reads and validates partial changes. Save only submitted fields. Verify that independent writes preserve one another and existing branding and chat settings.
- Extend `GET /api/config/` with `self_signup_enabled`, `member_chooses_trainer`, and `plans_included_in_membership`. Use the first two for the unauthenticated signup UI and the last for the staff assignment form. Keep `member_signup` as a derived compatibility field through the cutover. Give the relevant screens a refresh path when config becomes stale.
- Add a Persian membership policy form to `/system-settings`, using its current form patterns. Describe the effect of each switch, including the effect of switching away from included plans. Test admin-only reads and writes, default values, validation, and persistence.
- Merge this change first. Keep the environment flag in place until the integration step removes the final consumers. Use the same database defaults in all three branch test fixtures.

## Agent 1 · signup and trainer assignment

Own signup and staff intake sections of `apps/accounts/signup.py`, `permissions.py`, `serializers.py`, `views.py`, and `tests.py`. Own `front/src/pages/auth/SignupPage.jsx`, signup-specific `LoginPage.jsx` changes, `front/src/pages/dashboard/DashboardPage.jsx`, and `front/src/components/users/AddMemberModal.jsx`.

- Gate `POST /api/auth/register/` on self-signup and `GET /api/auth/signup-trainers/` on both signup and trainer choice. Reuse the active trainer query and minimal trainer summary. When choice is off, reject a non-null `trainer_id` and accept omitted or null. Refresh config and clear stale choices if policy changes while the form is open.
- Show active trainers and the “Let the gym choose” option only when choice is on. Allow signup with no chosen trainer, including when there are zero available trainers. Reuse `User.trainer`, the unassigned queue, trainer claim action, and admin reassignment. Existing assignments keep their trainer.
- Split `UserViewSet.create` authorization from update, password, and membership actions. Admins and trainers can create members. Trainers can create only members, and the server rejects membership dates in trainer requests. Show trainers the intake form without date inputs or date defaults. Leave trainer-created members in the unassigned queue so the existing claim flow decides assignment. Keep the admin-only staff-account creation paths.
- Use Agent 2’s member home rule for the post-signup redirect, and update signup copy to follow the selected policy. Keep the waiting-for-plan filter usable in either intake mode.
- Verify all signup and trainer-choice combinations against the server and form, including inactive trainer IDs, a stale signup form, no available trainers, and a member with no trainer who can be claimed or assigned. Verify that admin and trainer intake works when public registration is closed, that accounting cannot create an account, and that trainers cannot set paid dates or create staff.

## Agent 2 · membership gates and free features

Own the membership permission module, `MeSerializer` membership fields, and the moves/blog/chat/body/foods API gates. The React entry points are `front/src/routes/AppRoutes.jsx`, `front/src/routes/ProtectedRoute.jsx`, `front/src/constants/navigation.js`, `front/src/layouts/AppLayout.jsx`, and `front/src/pages/settings/SettingsPage.jsx`. Coordinate with Agent 1 on login and signup redirects and Agent 3 on plan routes and session history.

- Add a reusable server-side `MemberAccessAllowed` permission. It allows eligible staff and members with an active membership or free-feature access. Apply it alongside existing authentication, role, owner, and object checks. Return HTTP 402 with `code: membership_payment_required` when membership is the reason access is blocked.
- Expose `member_access_locked` and existing `is_membership_active` on `/api/auth/me/`. Use `member_access_locked` to send restricted members to `/settings`, hide gated navigation, prevent deep links from mounting gated pages, and stop chat unread polling. Settings shows the current membership status, how to contact the front desk, and a way to refresh status after payment. Keep login, token refresh, own profile/avatar, and password change available.
- Gate the moves library and media, blog and covers, chat including attachments and unread counts, foods API, personal measurements, health conditions, body photos, and body-photo examples. Keep staff permissions and visibility rules in place. Keep legitimate profile and branding images available for Settings.
- Close the direct file URL gap for first-party media associated with gated features. Existing move demos and blog covers are served under `/media/`, including in `docker/nginx/app.conf` and Django development URLs. Route those uploads through authenticated, policy-aware delivery and disable their old public paths in production and development. Verify existing uploads, draft visibility, and video playback and seeking. An external video URL is subject to the external host’s access policy.
- Keep membership date semantics aligned across API and UI. Honor any recorded future start date and keep the membership end date inclusive. An absent start remains valid for existing records with a current end date. Verify dates around start, expiry, and renewal, the Settings-only allowlist, staff access, direct file and API requests, and a policy change in an already-open member session.

## Agent 3 · assigned plans and separate fees

Own `apps/plan_assignments.py`, workout/diet/supplement assignment models, migrations, serializers, views, and URLs, plan-facing accounting actions, and the related React plan, session, and assignment components. Use Agent 2’s shared member access contract.

- Replace the signup-based `User.plans_locked` and `PlansUnlocked` with two checks. Require active membership for workout, diet, and supplement content, then require a paid assignment when plans are separate. Keep existing ownership, assignment scope, and active/history behavior. Return HTTP 402 with `code: plan_payment_required` for a plan-specific denial, and `membership_payment_required` when the monthly membership blocks access.
- Give each assignment a per-member quote with a positive fixed-point amount and an explicit currency code, plus a recorded payment with timestamp and recording staff. Use a shared implementation across all three assignment types. Trainers and admins quote while assigning a plan or price an existing unpaid assignment. Admin and accounting can record payment through an explicit action. Both staff surfaces show quote and payment status. Members see the same amount and currency.
- Validate pricing before assignment creation or any status change caused by creation. Record payment atomically and idempotently for the target assignment. Preserve paid amounts and payment evidence when assignments are archived or templates are retired. Enforce payment-recording permissions in all write paths, and ensure the new payment action leaves collection-create permissions unchanged.
- Member plan lists return private summaries for locked assignments, with their own `access_status` and amount/currency when quoted. Omit plan contents and active day details for locked entries. Use `available`, `membership_payment_required`, `plan_payment_required`, and `plan_price_pending` as the four statuses. Update workout, diet, supplement, and plan history UI to handle mixed states. Add an owner-scoped workout assignment detail endpoint for deep links. Check the same entitlement within the finish-day transaction before logging a session or advancing the day. Workout session history can keep activity totals, but should redact plan/day snapshots when the assignment is locked or no longer exists.
- Verify all three plan types in included and separate modes. Exercise active and historical assignments together, unquoted legacy items, currency/amount validation, trainer scope, admin/accounting payment recording, duplicate recording, and cross-member access. Verify that payment for one assignment has no effect on others or membership dates, and that a rejected finish-day leaves session and day state intact.

## Integration and rollout · after all three branches

- Merge Foundation, then the three agents’ changes. Agents 1 and 2 touch different account classes in some of the same files. In `AppRoutes.jsx`, Agent 2 owns the general gate and Agent 3 owns the plan-specific gate. Reconcile `LoginPage.jsx`, `/auth/me`, shared account tests, the membership expiry refresh in `AuthContext.jsx` and `axiosClient.js`, and `DashboardPage.jsx`/`UserDetailPage.jsx` references to the retired `plans_locked` flag. Keep the new permissions authoritative when a cached client is stale. A fee-due error should update the affected assignment UI.
- Seed existing installations deliberately before cutover. Use a one-time operator step to save the effective legacy setting (`staff` becomes off, `self` becomes on). Existing installations that relied on the old implicit `staff` default seed off as well. Set this before the new public signup endpoint receives traffic, either during staging or during the deploy maintenance window. Fresh installs skip that step and default to on. Check current member dates before enabling the new plan gate. Staff-managed members with no active date currently have plan access and will need a recorded active membership under the new rule. Existing membership dates, trainer assignments, and plan assignments carry forward. Payment records start from actual payments.
- Remove `MEMBER_SIGNUP` from `gym_backend/settings/base.py`, `.env.example`, `docker/gym.env.example`, and the current deployment instructions after replacing every runtime consumer and test override. Document the cutover, defaults, and manual fee recording in `DEPLOY.md`. Leave archived releases alone.
- Run `python manage.py makemigrations --check --dry-run` and `python manage.py test` in the project environment, and `npm run build` in `front`. Exercise the full browser flow with admin, trainer, accounting, and member sessions. Cover restricted signup, renewal, a separately paid plan, old and new plan access in the same list, and direct URLs to restricted media. Verify an existing database upgrade and a fresh install separately.
