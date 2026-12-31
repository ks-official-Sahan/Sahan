# Glossary

**Work**:
A project shown on the portfolio's works page.
_Avoid_: Project (on its own), case study

**Feedback**:
Words a client or collaborator writes about working with Sahan, sent from the public site. It is Pending until a developer or super admin Approves it (then it is shown on the site) or Rejects it (never shown). An Approved Feedback may be Featured, which puts it on the home page in a chosen order.
_Avoid_: Testimonial, review, comment

**Feedback invite**:
A single-use link asking one named person for Feedback. It is Open until that person sends their Feedback (Used), 30 days pass (Expired), or it is withdrawn (Revoked). It gives no access to the admin panel.
_Avoid_: Invitation (that is a team account invite), review request, feedback link

**Product**:
Something Sahan runs live for himself or a client, watched from the admin panel. A Product may be linked to the Work that presents it, and may have no Monitors yet when it is not deployed.
_Avoid_: Project, app, site

**Monitor**:
One recurring check on a Product: a web address answering, a host accepting connections, a domain resolving, or the latest deploy succeeding.
_Avoid_: Check (a Check is one run of a Monitor), probe

**Check**:
One run of a Monitor at a point in time, with its outcome.
_Avoid_: Ping, result

**Incident**:
A period during which a Monitor keeps failing, from the first confirmed failure until it passes again.
_Avoid_: Outage, downtime, alert

**API client**:
Another site allowed to read the signed GitHub feed with its own key.
_Avoid_: Consumer, integration, app

**Link health**:
Whether each of a Work's links was reachable at the last daily check.
_Avoid_: Link status, uptime (uptime belongs to a Monitor)

**Fail mode**:
What a rate limit does when its backend is unreachable: open admits the request, closed refuses it.
_Avoid_: Fallback, degraded mode

**Sign-in link**:
An emailed link that reveals the hidden admin sign-in page until it expires. It identifies no person and replaces neither the password nor the second factor.
_Avoid_: Magic link, login link, invite

**Known browser**:
A browser that held a signed-in session in the last 30 days. It is shown the login page when that session ends; any other browser is shown nothing. It identifies no person and replaces neither the password nor the second factor.
_Avoid_: Trusted device, remembered device

**Trusted publishing**:
npm accepts a release of a package from the one named workflow of this repository, with no stored token.
_Avoid_: OIDC publish, tokenless release

**Package**:
A library published to npm under the `@sahan-sac` scope.
_Avoid_: Module, library, dependency
