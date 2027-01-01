# Event analytics — last 30 days

Collected 2027-01-01T15:07:59.268Z. Own/QA/automated accounts excluded.
Row cap: the lane fetches at most 50000 rows per project and hit it for michi-maker, tcgscan. Rows older than 2026-12-03 01:15:36.593876+00 were dropped, so any window reaching back past that point is a floor there; windows inside it are exact.
The HTML report carries a 24h / 7d / 14d / 30d toggle and hover rosters; this file is the 30d view.

## Michi-Maker

1799 sessions · 43525 events · 164 accounts + 761 guests · median session 1m
Excluded: 963 sessions, 5860 events (our own, QA and automated accounts).

| Window | Sessions | Events | People |
| --- | ---: | ---: | ---: |
| 24h | 56 | 861 | 44 |
| 7d | 540 | 11925 | 325 |
| 14d | 919 | 20876 | 549 |
| 30d | 1799 | 43525 | 925 |

### PRO trial: awareness to activation

_Of the people a trial can even be offered to, how many see it, and how many start one?_

> **761** of 925 people in this window are guests and are not counted here. Guests are set aside, not counted as a drop-off. useTrial returns 'ineligible' with no session (use-trial.ts, the fetch effect returns early for guests), so TrialCta renders null and pro.offer_shown cannot fire for a signed-out visitor. Counting them made a structural impossibility look like a 95% leak. Their route into this population is the signup funnel above.

- **164** Signed-in account (100% of top)
- **162** Did anything past the open (98.8% of top)
- **0** Was shown the PRO offer (0% of top)
- **0** Started a PRO trial (0% of top)

### The wall: refusal to trial

_When a plan limit actually stops someone, does the trial offer sitting there convert them?_

- **57** Was stopped by a plan limit (6.2% of top)
- **0** Was shown the PRO offer (0% of top)
- **0** Pressed start (0% of top)
- **0** Started a PRO trial (0% of top)

### First-session activation

_Do people who open the app ever do the core thing it is for?_

- **901** Opened the app (97.4% of top)
- **895** Viewed a page (96.8% of top)
- **14** Tried a demo (1.5% of top)
- **12** Made something real (1.3% of top)

### Guest to account

_Do anonymous guests ever convert into real accounts, and does the upgrade actually complete?_

- **872** Started as a guest (100% of top)
- **846** Did anything at all (97% of top)
- **104** Submitted the upgrade (11.9% of top) — see gap `upgrade_unconfirmed`
- **104** Completed it (ground truth) (11.9% of top)

#### Where sign-ups start

| Page | Button | Opened the sheet | Started sign-up | Made an account |
| --- | --- | ---: | ---: | ---: |
| `/binder/:id` | (none) | 2 | 2 | 2 |
| `/` | (none) | 2 | 0 | 0 |
| `/` | Cancel [wizard-back] | 1 | 1 | 0 |
| `/discover` | Discover binders | 1 | 1 | 0 |
| `/my-binders` | Go to my binders | 1 | 1 | 1 |
| `/my-binders` | My Binders | 1 | 0 | 0 |

_Per page and button that opened the account sheet (MIC-132). Opened: people with auth.sheet_open there. Started: auth.signup_start there. Made an account: account.created after their last sign-up start, which was there. One person can appear on several rows. Tracked from 2026-12-30; earlier days have no rows, which means not tracked, not no one._

### Print & QR campaigns

| Campaign | People | Sessions | Converted on a visit | Signups carrying the code |
| --- | ---: | ---: | ---: | ---: |
| `ig_bio` (instagram · organic_social) | 36 | 41 | 6 | 0 |
| `channel` (youtube · organic_social) | 4 | 5 | 0 | 0 |
| `sk_3c_b03_pin` (pinterest · organic_social) | 1 | 1 | 0 | 0 |

### What we asked of people

| Wall | Where | Shown | People | Guests | How | Offer | Backed out |
| --- | --- | ---: | ---: | ---: | --- | --- | --- |
| `findSimilar` | binder_editor | 37 | 10 | 7 | dialog 7, toast 30 | upgrade 7, toast 30<br>_trial rendered on 0 of 37_ | not_now 4, close 3 |
| `binders` | my_binders | 29 | 23 | 19 | dialog 5, toast 24 | upgrade 5, toast 24<br>_trial rendered on 0 of 29_ | not_now 2, close 3 |
| `artUploads` | binder_editor | 18 | 10 | 4 | dialog 8, toast 10 | upgrade 8, toast 10<br>_trial rendered on 0 of 18_ | not_now 3, close 5 |
| `themeSearch` | binder_editor | 15 | 11 | 5 | dialog 8, toast 7 | upgrade 8, toast 7<br>_trial rendered on 0 of 15_ | not_now 3, close 5 |
| `pagesPerBinder` | binder_editor | 9 | 4 | 0 | dialog 4, toast 5 | upgrade 4, toast 5<br>_trial rendered on 0 of 9_ | not_now 1, close 3 |
| `findSimilar` | browse | 2 | 1 | 0 | dialog 1, toast 1 | upgrade 1, toast 1<br>_trial rendered on 0 of 2_ | not_now 1 |
| `binders` | browse | 1 | 1 | 0 | dialog 1 | upgrade 1<br>_trial rendered on 0 of 1_ | close 1 |
| `binders` | build_wizard | 1 | 1 | 0 | inline 1 | upgrade 1<br>_trial rendered on 0 of 1_ | close 1 |
| `themeSearch` | browse | 1 | 1 | 1 | toast 1 | toast 1<br>_trial rendered on 0 of 1_ | _none recorded_ |

A row is one wall — the `limit_key` and the surface it was met on. **Shown** counts impressions of the block, not people sitting at a cap: an account can be at 16 of 16 for weeks and emit nothing. The **Offer** column is two things: what the wall said it was about to draw, then what the stream saw render (a `pro.offer_shown` in the same session on the same `surface`, within a minute). Where they disagree, the second is the truth.

| Prompt | Shown | People | What came back |
| --- | ---: | ---: | --- |
| The sharing attestation (`rights-attestation`) | 147 | 131 | accepted 39, dismissed 93, abandoned 4 _(+11 left with it open — tab shut before an answer)_ |
| Their profile photo (`avatar-consent`) | 22 | 16 | accepted 3, declined 2, dismissed 13, abandoned 13 |

**dismissed** is a closed dialog, **abandoned** is a screen left with it open, **left with it open** is a tab shut before either — three different silences. Two of these are a privacy correction and a legal attestation: their numbers are a record of what was asked and answered, never a rate to drive up.

### What guests did past the open

872 people opened as a guest across 1271 sessions.

| How far they got | People | of 872 |
| --- | ---: | ---: |
| Opened and left | 26 | 3% |
| Looked at a page or two | 296 | 33.9% |
| Wandered the site | 207 | 23.7% |
| Built something | 343 | 39.3% |

Of the 343 who built something, **97** created an account.

**55** guests walked to a pricing page; **0** saw the PRO offer. `TrialCta` renders only when `isSignedIn && !is_anonymous`, so a guest there sees no offer by design.

| Guest action | People | Times |
| --- | ---: | ---: |
| holiday.popup_shown (`holiday.popup_shown`) | 709 | 774 |
| Pressed a landing-page button (`landing.cta`) | 569 | 625 |
| Opened the new-binder wizard (`wizard.shown`) | 361 | 551 |
| Created a binder (`binder.add`) | 338 | 406 |
| Picked a binder kind in the wizard (`wizard.kind`) | 314 | 539 |
| Reached a walkthrough step (`walkthrough.step`) | 310 | 698 |
| Was shown the binder walkthrough (`walkthrough.shown`) | 310 | 445 |
| Left the walkthrough (`walkthrough.done`) | 237 | 274 |
| Pressed Create in the wizard (`wizard.create`) | 223 | 278 |
| Added cards (`card.add`) | 189 | 2307 |
| Moved or swapped a pocket (`pocket.move`) | 162 | 3093 |
| Saw a create-account wall (`signin.perk_shown`) | 131 | 260 |
| Opened Complete page (`complete_open`) | 130 | 259 |
| Started Google sign-in (`auth.oauth_start`) | 127 | 156 |
| Added a page (`page.add`) | 125 | 303 |
| Cleared pockets (`pocket.clear`) | 122 | 1326 |
| Took a free taste of a PRO feature (`taste.used`) | 108 | 185 |
| Account created (`account.created`) | 104 | 120 |
| Answered a prompt (`prompt.answered`) | 100 | 116 |
| Was shown a prompt (`prompt.shown`) | 100 | 111 |
| Opened Arrange (`arrange_open`) | 91 | 372 |
| Fill page composed (`autofill.run`) | 90 | 137 |
| Tried the theme search demo (`demo.theme_search`) | 85 | 174 |
| Placed artwork (`pocket.art`) | 80 | 981 |
| Searched cards (`card.search`) | 78 | 148 |
| Completed a page (`complete_pick`) | 76 | 100 |
| Ran a theme search that searched a synonym group (`similar_words.searched`) | 67 | 364 |
| Picked a set over the page cap in the wizard (`wizard.cap_ask`) | 58 | 67 |
| Used the tray (`pocket.tray`) | 56 | 373 |
| Opened the daily puzzle (`puzzle.opened`) | 54 | 73 |
| Changed the pocket grid (`binder.grid`) | 51 | 54 |
| Undo or redo (`editor.undo`) | 47 | 224 |
| Hit a plan limit (`cap.gate_shown`) | 45 | 90 |
| Guessed at the puzzle (`puzzle.guess_submitted`) | 37 | 162 |
| Was offered the daily puzzle (`puzzle.offer_shown`) | 33 | 104 |
| Saw the card-landed celebration (`walkthrough.celebration`) | 30 | 40 |
| Searched stock art (`art.search`) | 27 | 68 |
| Deleted a binder (`binder.delete`) | 26 | 46 |
| Tapped Create account on a wall (`signin.perk_click`) | 26 | 30 |
| Changed the page background (`binder.background`) | 24 | 95 |
| pocket.art_edit (`pocket.art_edit`) | 23 | 70 |
| Made a binder public or private (`binder.public`) | 22 | 22 |
| Google account already had a michi account (`auth.link_exists`) | 22 | 22 |
| Opened Fill page (`autofill.open`) | 20 | 51 |
| Backed out of a limit (`cap.gate_dismissed`) | 19 | 22 |
| Solved the daily puzzle (`puzzle.solved`) | 19 | 19 |
| Previewed the print sheets (`print.preview`) | 18 | 26 |
| Removed a page (`page.remove`) | 17 | 66 |
| holiday.popup_cta (`holiday.popup_cta`) | 17 | 17 |
| A request to our servers failed (`net.fail`) | 16 | 26 |
| puzzle.revealed (`puzzle.revealed`) | 14 | 16 |
| Set a pocket finish (`pocket.finish`) | 12 | 63 |
| Signed in (`auth.login`) | 12 | 17 |
| Applied an arrangement (`arrange_pick`) | 11 | 19 |
| Tried the example import (`demo.csv_import`) | 11 | 15 |
| Handed a binder page out as a picture (`page.picture`) | 10 | 46 |
| Split an art piece (`pocket.split`) | 10 | 38 |
| Changed binder styling (`binder.style`) | 9 | 49 |
| Opened Stripe Checkout (`offer.checkout_start`) | 9 | 12 |
| Answered the puzzle offer (`puzzle.choice`) | 9 | 9 |
| art.tidy (`art.tidy`) | 8 | 8 |
| Opened the account sheet (`auth.sheet_open`) | 8 | 8 |
| Started a PRO trial (`trial.start`) | 7 | 7 |
| Styled a pocket (`pocket.style`) | 6 | 28 |
| Opened the wishlist (`wishlist.shown`) | 6 | 8 |
| arrange_shuffle (`arrange_shuffle`) | 5 | 38 |
| CSV import failed (`csv.import_failed`) | 5 | 20 |
| Saw a change-didn't-save banner (`save_error.shown`) | 5 | 12 |
| Started creating an account (`auth.signup_start`) | 5 | 5 |
| Pasted or loaded a CSV (shape read) (`csv.analyzed`) | 4 | 51 |
| Reordered pages (`page.reorder`) | 4 | 12 |
| Save error checked against the server (`save_error.checked`) | 4 | 12 |
| collector.binder (`collector.binder`) | 4 | 9 |
| Sign-in return ended without an account (`auth.callback_failed`) | 3 | 3 |
| Clicked out to a store (`affiliate.click`) | 3 | 3 |
| Dismissed a save-error banner (`save_error.dismissed`) | 2 | 7 |
| Opened the feedback form (`feedback.shown`) | 2 | 2 |
| Tried tri-color search (`demo.tricolor_search`) | 2 | 2 |
| Asked for name ideas (`names.ideas`) | 1 | 7 |
| Merged art pieces (`pocket.merge`) | 1 | 3 |
| Hit the name ideas limit (`names.ideas_limit`) | 1 | 2 |
| Account deleted (`account.deleted`) | 1 | 2 |
| Duplicated a binder (`binder.duplicate`) | 1 | 2 |
| Renamed a binder (`binder.rename`) | 1 | 2 |
| Changed a binder cover (`binder.cover`) | 1 | 2 |
| Reloaded after a save error (`save_error.reload`) | 1 | 2 |
| Checkout could not be opened (`offer.checkout_failed`) | 1 | 1 |
| Downloaded the full-size share image (`share.hires`) | 1 | 1 |
| Imported a CSV (`csv.import`) | 1 | 1 |
| Tried to put back unsaved changes (`save_error.put_back`) | 1 | 1 |

| Route guests reached | People | Views |
| --- | ---: | ---: |
| `/` | 540 | 1481 |
| `/binder/:id` | 461 | 1539 |
| `/new-binder` | 361 | 651 |
| `/my-binders` | 214 | 616 |
| `/discover` | 177 | 493 |
| `/michi-method` | 125 | 269 |
| `/auth-callback` | 118 | 127 |
| `/browse` | 78 | 172 |
| `/plans` _(pricing)_ | 54 | 113 |
| `/daily` | 54 | 85 |
| `/collect` | 52 | 102 |
| `/learn` | 51 | 113 |

| Event | Fired | People |
| --- | ---: | ---: |
| Left a page (dwell recorded) (`page.leave`) | 10378 | 798 |
| Viewed a page (`page.view`) | 7189 | 898 |
| Moved or swapped a pocket (`pocket.move`) | 5027 | 190 |
| Added cards (`card.add`) | 3509 | 217 |
| Cleared pockets (`pocket.clear`) | 1987 | 146 |
| Session started (`session.start`) | 1744 | 901 |
| Placed artwork (`pocket.art`) | 1274 | 98 |
| holiday.popup_shown (`holiday.popup_shown`) | 808 | 726 |
| Used the tray (`pocket.tray`) | 788 | 69 |
| Reached a walkthrough step (`walkthrough.step`) | 709 | 317 |
| Pressed a landing-page button (`landing.cta`) | 638 | 570 |
| Opened the new-binder wizard (`wizard.shown`) | 577 | 375 |
| Picked a binder kind in the wizard (`wizard.kind`) | 559 | 325 |
| Opened Arrange (`arrange_open`) | 555 | 101 |
| Added a page (`page.add`) | 465 | 146 |
| Was shown the binder walkthrough (`walkthrough.shown`) | 452 | 317 |
| Created a binder (`binder.add`) | 436 | 352 |
| Undo or redo (`editor.undo`) | 417 | 62 |
| Ran a theme search that searched a synonym group (`similar_words.searched`) | 391 | 73 |
| Opened Complete page (`complete_open`) | 346 | 140 |
| Pressed Create in the wizard (`wizard.create`) | 289 | 232 |
| Saw a create-account wall (`signin.perk_shown`) | 283 | 139 |
| Left the walkthrough (`walkthrough.done`) | 280 | 243 |
| Pasted or loaded a CSV (shape read) (`csv.analyzed`) | 270 | 5 |
| Set a pocket finish (`pocket.finish`) | 265 | 18 |
| Searched cards (`card.search`) | 210 | 88 |
| Took a free taste of a PRO feature (`taste.used`) | 205 | 118 |
| Was offered the daily puzzle (`puzzle.offer_shown`) | 198 | 52 |
| arrange_shuffle (`arrange_shuffle`) | 192 | 7 |
| Guessed at the puzzle (`puzzle.guess_submitted`) | 192 | 43 |
| Tried the theme search demo (`demo.theme_search`) | 190 | 93 |
| Fill page composed (`autofill.run`) | 186 | 98 |
| Was shown a prompt (`prompt.shown`) | 169 | 134 |
| Answered a prompt (`prompt.answered`) | 167 | 131 |
| Started Google sign-in (`auth.oauth_start`) | 156 | 127 |
| Completed a page (`complete_pick`) | 145 | 82 |
| Changed the page background (`binder.background`) | 142 | 31 |
| Account created (`account.created`) | 130 | 110 |
| pocket.art_edit (`pocket.art_edit`) | 125 | 29 |
| Hit a plan limit (`cap.gate_shown`) | 113 | 57 |
| Removed a page (`page.remove`) | 84 | 24 |
| Opened the daily puzzle (`puzzle.opened`) | 84 | 61 |
| Searched stock art (`art.search`) | 81 | 30 |
| Split an art piece (`pocket.split`) | 75 | 13 |
| Reordered pages (`page.reorder`) | 74 | 11 |
| Changed the pocket grid (`binder.grid`) | 73 | 55 |
| Picked a set over the page cap in the wizard (`wizard.cap_ask`) | 67 | 58 |
| Deleted a binder (`binder.delete`) | 61 | 30 |
| Handed a binder page out as a picture (`page.picture`) | 57 | 12 |
| Changed binder styling (`binder.style`) | 54 | 10 |
| Opened Fill page (`autofill.open`) | 52 | 21 |
| Saw the card-landed celebration (`walkthrough.celebration`) | 40 | 30 |
| Signed in (`auth.login`) | 35 | 25 |
| Backed out of a limit (`cap.gate_dismissed`) | 35 | 30 |
| Previewed the print sheets (`print.preview`) | 34 | 24 |
| Tapped Create account on a wall (`signin.perk_click`) | 30 | 26 |
| art.tidy (`art.tidy`) | 29 | 15 |
| Styled a pocket (`pocket.style`) | 29 | 7 |
| A request to our servers failed (`net.fail`) | 27 | 17 |
| Applied an arrangement (`arrange_pick`) | 25 | 13 |
| Made a binder public or private (`binder.public`) | 23 | 23 |
| Solved the daily puzzle (`puzzle.solved`) | 23 | 22 |
| Google account already had a michi account (`auth.link_exists`) | 22 | 22 |
| holiday.popup_cta (`holiday.popup_cta`) | 20 | 20 |
| CSV import failed (`csv.import_failed`) | 20 | 5 |
| puzzle.revealed (`puzzle.revealed`) | 19 | 17 |
| Opened Stripe Checkout (`offer.checkout_start`) | 18 | 14 |
| Tried the example import (`demo.csv_import`) | 18 | 12 |
| Saw the returned-binder banner (`returned_binder.shown`) | 15 | 2 |
| collector.binder (`collector.binder`) | 12 | 5 |
| Saw a change-didn't-save banner (`save_error.shown`) | 12 | 5 |
| Save error checked against the server (`save_error.checked`) | 12 | 4 |
| Started a PRO trial (`trial.start`) | 11 | 10 |
| Answered the puzzle offer (`puzzle.choice`) | 11 | 11 |
| Merged art pieces (`pocket.merge`) | 10 | 2 |
| Opened the wishlist (`wishlist.shown`) | 10 | 7 |
| Asked for name ideas (`names.ideas`) | 8 | 2 |
| Opened the account sheet (`auth.sheet_open`) | 8 | 8 |
| Dismissed a save-error banner (`save_error.dismissed`) | 7 | 2 |
| Started creating an account (`auth.signup_start`) | 5 | 5 |
| Swapped two pages (`page.swap`) | 4 | 1 |
| Clicked out to a store (`affiliate.click`) | 4 | 4 |
| Sign-in return ended without an account (`auth.callback_failed`) | 3 | 3 |
| Opened the feedback form (`feedback.shown`) | 3 | 3 |
| Downloaded the full-size share image (`share.hires`) | 3 | 2 |
| Copied or moved a page to another binder (`page.send`) | 3 | 1 |
| Imported a CSV (`csv.import`) | 3 | 2 |
| Hit the name ideas limit (`names.ideas_limit`) | 2 | 1 |
| Account deleted (`account.deleted`) | 2 | 1 |
| Duplicated a binder (`binder.duplicate`) | 2 | 1 |
| Renamed a binder (`binder.rename`) | 2 | 1 |
| Tried tri-color search (`demo.tricolor_search`) | 2 | 2 |
| Changed a binder cover (`binder.cover`) | 2 | 1 |
| Reloaded after a save error (`save_error.reload`) | 2 | 1 |
| Checkout could not be opened (`offer.checkout_failed`) | 1 | 1 |
| Tried to put back unsaved changes (`save_error.put_back`) | 1 | 1 |

Instrumentation: 94/132 events verified firing (all traffic, all time).

Never fired by anyone (unverified): `landing.skip`, `deploy.live`, `returned_binder.open`, `returned_binder.dismiss`, `demo.curation`, `demo.print`, `compose.pages_kept`, `pro.offer_shown`, `pro.offer_declined`, `trial.start_click`, `trial.start_failed`, `csv.sheet_opened`, `csv.file_chosen`, `csv.import_started`, `demo.csv_imported`, `save_error.reload_failed`, `search.no_results`, `share.format`, `share.qr`, `binder.rebuild_from_tcgscan`, `tcgscan.pairing_click`, `wizard.chat`, `wizard.reveal`, `wizard.reveal_continue`, `wizard.preview`, `story.build`, `feedback.submitted`, `feedback.failed`, `wishlist.vote`, `wishlist.vote_failed`, `wishlist.submitted`, `wishlist.submit_failed`, `offer_checkout_start`, `puzzle.guess_failed`, `page.duplicate`, `page.compact`, `share.link`, `art.link`

Works, but not yet from a real user: `signup.landing`, `card.picture`, `app.error`, `share.pages_featured`, `print.download`

Registered, not yet fired: `share.link_created`, `share.link_copied`, `share.link_opened`, `binder.reshare`

## TCGScan

95 sessions · 526 events · 1 account + 61 guests · median session 32s
Excluded: 42 sessions, 89 events (our own, QA and automated accounts).

| Window | Sessions | Events | People |
| --- | ---: | ---: | ---: |
| 24h | 0 | 0 | 0 |
| 7d | 32 | 181 | 8 |
| 14d | 76 | 404 | 51 |
| 30d | 95 | 526 | 62 |

### PRO trial: awareness to activation

_Of the people a trial can even be offered to, how many see it, and how many start one?_

> **61** of 62 people in this window are guests and are not counted here. Guests are set aside, not counted as a drop-off. useTrial returns 'ineligible' with no session (use-trial.ts, the fetch effect returns early for guests), so TrialCta renders null and pro.offer_shown cannot fire for a signed-out visitor. Counting them made a structural impossibility look like a 95% leak. Their route into this population is the signup funnel above.

- **1** Signed-in account (100% of top)
- **1** Did anything past the open (100% of top)
- **0** Was shown the PRO offer (0% of top)
- **0** Started a PRO trial (0% of top)

### First-session activation

_Do people who open the app ever do the core thing it is for?_

- **62** Opened the app (100% of top)
- **62** Viewed a page (100% of top)
- **0** Tried a demo (0% of top)
- **0** Made something real (0% of top)

### Guest to account

_Do anonymous guests ever convert into real accounts, and does the upgrade actually complete?_

- **61** Started as a guest (100% of top)
- **61** Did anything at all (100% of top)
- **1** Submitted the upgrade (1.6% of top) — see gap `upgrade_unconfirmed`
- **0** Completed it (ground truth) (0% of top)

### What we asked of people

| Wall | Where | Shown | People | Guests | How | Offer | Backed out |
| --- | --- | ---: | ---: | ---: | --- | --- | --- |
| `collections` | collection_list | 2 | 2 | _not recorded_ | _not recorded 2_ | _not recorded 2_<br>_trial rendered on 0 of 2_ | _not recorded 2_ |

A row is one wall — the `limit_key` and the surface it was met on. **Shown** counts impressions of the block, not people sitting at a cap: an account can be at 16 of 16 for weeks and emit nothing. The **Offer** column is two things: what the wall said it was about to draw, then what the stream saw render (a `pro.offer_shown` in the same session on the same `surface`, within a minute). Where they disagree, the second is the truth.

### What guests did past the open

61 people opened as a guest across 91 sessions.

| How far they got | People | of 61 |
| --- | ---: | ---: |
| Opened and left | 0 | 0% |
| Looked at a page or two | 22 | 36.1% |
| Wandered the site | 36 | 59% |
| Built something | 3 | 4.9% |

Of the 3 who built something, **0** created an account.

**3** guests walked to a pricing page; **0** saw the PRO offer. `TrialCta` renders only when `isSignedIn && !is_anonymous`, so a guest there sees no offer by design.

| Guest action | People | Times |
| --- | ---: | ---: |
| scan.riffle_pick (`scan.riffle_pick`) | 20 | 20 |
| Scan failed (`scan.failed`) | 3 | 3 |
| Scanned a card (`scan.capture`) | 2 | 9 |
| Opened a card (`card.open`) | 2 | 3 |
| Hit a plan limit (`cap.gate_shown`) | 2 | 2 |
| Backed out of a limit (`cap.gate_dismissed`) | 2 | 2 |
| Added a card to a collection (`collection.card_add`) | 2 | 2 |
| Signed in (`auth.login`) | 1 | 1 |
| Account created (`account.created`) | 1 | 1 |
| Added cards (`card.add`) | 1 | 1 |
| Renamed a collection (`collection.rename`) | 1 | 1 |

| Route guests reached | People | Views |
| --- | ---: | ---: |
| `/scan` | 53 | 75 |
| `/card/:n` | 31 | 50 |
| `/collection/col-shot` | 31 | 35 |
| `/storage/stg-shot-b1` | 22 | 24 |
| `/` | 18 | 52 |
| `/storage/stg-shot-s1` | 10 | 10 |
| `/browse` | 8 | 34 |
| `/collection` | 8 | 13 |
| `/settings` | 4 | 12 |
| `/plans` _(pricing)_ | 3 | 7 |
| `/support` | 2 | 3 |
| `/sessions` | 2 | 3 |

| Event | Fired | People |
| --- | ---: | ---: |
| Viewed a page (`page.view`) | 374 | 62 |
| Session started (`session.start`) | 95 | 62 |
| scan.riffle_pick (`scan.riffle_pick`) | 20 | 20 |
| Added cards (`card.add`) | 11 | 2 |
| Scanned a card (`scan.capture`) | 9 | 2 |
| Scan failed (`scan.failed`) | 3 | 3 |
| Opened a card (`card.open`) | 3 | 2 |
| Signed in (`auth.login`) | 2 | 2 |
| Hit a plan limit (`cap.gate_shown`) | 2 | 2 |
| Backed out of a limit (`cap.gate_dismissed`) | 2 | 2 |
| Added a card to a collection (`collection.card_add`) | 2 | 2 |
| Account created (`account.created`) | 1 | 1 |
| Deleted a collection (`collection.delete`) | 1 | 1 |
| Renamed a collection (`collection.rename`) | 1 | 1 |

Instrumentation: 14/29 events verified firing (all traffic, all time).

Never fired by anyone (unverified): `card.search`, `collection.card_remove`, `trial.start`, `pro.offer_shown`, `trial.start_failed`, `affiliate.click`, `offer.checkout_start`, `offer.checkout_failed`, `iap.purchase_start`, `iap.purchase_result`, `scan.sealed_hint`, `collection.sealed_add`, `external_marketplace_search_clicked`, `bulk_edit_applied`, `iap.restore`

Works, but not yet from a real user: `collection.create`

## Doggle

183 sessions · 584 events · 3 accounts + 176 guests · median session 0s
Excluded: 40 sessions, 202 events (our own, QA and automated accounts).

| Window | Sessions | Events | People |
| --- | ---: | ---: | ---: |
| 24h | 49 | 147 | 49 |
| 7d | 130 | 433 | 130 |
| 14d | 143 | 444 | 143 |
| 30d | 183 | 584 | 179 |

### Visitor to account

_Do signed-out visitors (QR scans included) become Doggle accounts?_

- **177** Arrived signed out (100% of top)
- **153** Viewed any screen (86.4% of top)
- **0** Created an account (0% of top) — see gap `doggle_oauth_signup_untracked`
- **0** Signed in on that visit (0% of top)

### What guests did past the open

177 people opened as a guest across 178 sessions.

| How far they got | People | of 177 |
| --- | ---: | ---: |
| Opened and left | 22 | 12.4% |
| Looked at a page or two | 144 | 81.4% |
| Wandered the site | 11 | 6.2% |
| Built something | 0 | 0% |

| Guest action | People | Times |
| --- | ---: | ---: |
| Session revalidated (plumbing) (`session.check`) | 154 | 182 |
| Opened a Discover panel (`discover.tab`) | 2 | 2 |
| Push permission answered (`push.permission_result`) | 1 | 1 |

| Route guests reached | People | Views |
| --- | ---: | ---: |
| `BlogPost` | 68 | 70 |
| `Login` | 38 | 48 |
| `Blog` | 15 | 22 |
| `PrivacyPolicy` | 11 | 11 |
| `Terms` | 8 | 8 |
| `Support` | 7 | 9 |
| `InviteLanding` | 7 | 8 |
| `Home` | 5 | 8 |
| `GroupDetail` | 4 | 4 |
| `DogPlaceDetail` | 3 | 3 |
| `Discover` | 2 | 2 |
| `DogProfile` | 2 | 2 |

| Event | Fired | People |
| --- | ---: | ---: |
| Viewed a page (`page.view`) | 218 | 155 |
| Session revalidated (plumbing) (`session.check`) | 188 | 156 |
| Session started (`session.start`) | 163 | 160 |
| recs.shown (`recs.shown`) | 4 | 1 |
| Asked for location permission (`location.permission_requested`) | 2 | 2 |
| Location permission answered (`location.permission_result`) | 2 | 2 |
| location.status (`location.status`) | 2 | 1 |
| Device reachable by push (`push.token_registered`) | 2 | 1 |
| Opened a Discover panel (`discover.tab`) | 2 | 2 |
| Push permission answered (`push.permission_result`) | 1 | 1 |

Instrumentation: 9/24 events verified firing (all traffic, all time).

Never fired by anyone (unverified): `auth.login`, `account.created`, `prompt.shown`, `prompt.answered`, `push.permission_requested`, `push.opened`, `walk.start`, `walk.end`, `walk.cancel`, `checkin.create`, `checkin.out`, `checkin.failed`, `session.recovered`, `session.expired`, `auth.signout_decision`

Works, but not yet from a real user: `session.unreachable`

## Pickleague

34 sessions · 91 events · 1 account + 26 guests · median session 10s
Excluded: 70 sessions, 383 events (our own, QA and automated accounts).

| Window | Sessions | Events | People |
| --- | ---: | ---: | ---: |
| 24h | 3 | 6 | 3 |
| 7d | 5 | 11 | 6 |
| 14d | 10 | 24 | 14 |
| 30d | 34 | 91 | 27 |

### Visitor to account

_Do signed-out visitors (QR scans included) become Pickleague accounts?_

- **27** Arrived signed out (100% of top)
- **23** Viewed any screen (85.2% of top)
- **2** Created an account (7.4% of top)
- **1** Signed in on that visit (3.7% of top)

### What guests did past the open

27 people opened as a guest across 31 sessions.

| How far they got | People | of 27 |
| --- | ---: | ---: |
| Opened and left | 3 | 11.1% |
| Looked at a page or two | 19 | 70.4% |
| Wandered the site | 5 | 18.5% |
| Built something | 0 | 0% |

| Guest action | People | Times |
| --- | ---: | ---: |
| Account created (`account.created`) | 3 | 4 |
| auth.link_failed (`auth.link_failed`) | 2 | 3 |
| appstore.click (`appstore.click`) | 2 | 2 |
| recs.shown (`recs.shown`) | 1 | 1 |
| Signed in (`auth.login`) | 1 | 1 |
| auth.reset_requested (`auth.reset_requested`) | 1 | 1 |

| Route guests reached | People | Views |
| --- | ---: | ---: |
| `Login` | 18 | 32 |
| `Register` | 7 | 11 |
| `Home` | 1 | 4 |
| `FirstRun` | 1 | 1 |
| `PlayerProfile` | 1 | 1 |
| `CheckEmail` | 1 | 1 |

| Event | Fired | People |
| --- | ---: | ---: |
| Viewed a page (`page.view`) | 50 | 23 |
| Session started (`session.start`) | 29 | 20 |
| Account created (`account.created`) | 4 | 3 |
| auth.link_failed (`auth.link_failed`) | 3 | 2 |
| appstore.click (`appstore.click`) | 2 | 2 |
| recs.shown (`recs.shown`) | 1 | 1 |
| Signed in (`auth.login`) | 1 | 1 |
| auth.reset_requested (`auth.reset_requested`) | 1 | 1 |

Instrumentation: 4/4 events verified firing (all traffic, all time).

## Tracking gaps

### The binder editor emits nothing about editing `binder_editor_blind` (blocking, open)

src/components/binder/ has exactly two track() calls - demo.print and demo.tricolor_search, both upsells. There is no event for entering edit mode, pressing a pocket, opening or closing the cards dock, typing in its search box, or starting a drag that never lands. The workbench is the product and the stream cannot see any of it. Measured cost: 136 single-sitting sessions in which a binder was created averaged 15 minutes long with 6 minutes of silence at the end, and 56 of them (41%) went over a minute with the session alive and nothing recorded.

**Effect:** makes every 'why did they stop' question unanswerable from the stream - the 69 people who made a binder and never added a card have an event history of page.view, session.start and binder.add, and nothing else

**Fix:** Emit binder.slot_press { filled }, dock.open / dock.close { tab, fit }, card.search from the dock's own box (michi's only search event is search.no_results, and it fires from ColorSearchSheet, not the main box - see tcgscan_search_blind), and a drag that starts without landing. The walkthrough shipped 2026-09-10 covers the teaching half of this; it does not make the editor observable.

### A real trial activation produced no trial.start event `trial_start_dropped` (high, open)

Found 2026-08-08 by activating a trial by hand on an owner account. Ground truth recorded it — public.pro_trials gained a row and entitlements a 14-day tier_pro grant, both stamped 23:33:09.484Z — but analytics_events has no trial.start, and has never had one. The call site is not missing: michi-maker/src/components/monetization/TrialCta.tsx:61 calls track('trial.start', { surface }) immediately after the RPC resolves, and its catch would have emitted trial.start_failed had the RPC thrown. Neither appeared. The cause is the guard at michi-maker/src/lib/analytics.ts:385 — `if (!supabase || !cachedUser) return;` — which discards an event when the analytics module has not yet been handed the auth identity by resetSessionUser(). Corroborated by the clock: michi's analytics_sessions row for that user was not created until 23:33:31.262Z, 21.8 seconds AFTER the grant, so no session and no cachedUser existed at the moment of the click. Every event emitted in that window is lost with no error and no counter.

**Effect:** understates trial starts, and silently — the surface attribution just added by trial_awareness cannot be joined to an activation, so offer-to-start conversion stays unmeasurable even though both ends now exist

**Fix:** Preferred: emit from the start_pro_trial RPC server-side, which cannot be lost to a bootstrap race, a crash, or a blocked request — the comment at TrialCta.tsx:59 already names this as the more authoritative option. Cheaper alternative: buffer events emitted while cachedUser is null and flush on resetSessionUser(), rather than dropping them. Either way the drop should stop being silent — a swallowed analytics failure is correct, an unrecorded one that nothing counts is not. Specced in ../tcgscan/ANALYTICS-TRIAL-START-DROPPED.md.

### TCGScan cannot see its own search queries `tcgscan_search_blind` (medium, open)

Free-typed search on tcgscan runs inside the shared tcgscan-browse package, which exposes no onEvent callback, so the app cannot observe a query or its result count. What it emits are proxies from outside the kit: card.search { kind: 'similar' } when find-similar is pressed, and card.open when a detail opens (documented at tcgscan-app/src/app/(tabs)/browse/index.tsx:169). michi has no such boundary and does emit search.no_results. Discovered 2026-08-06 while verifying the gap fixes; it is why search.no_results is registered for michi only rather than pending forever on tcgscan.

**Effect:** tcgscan search volume and zero-result rate are both unmeasurable; card.search understates real searching

**Fix:** add an onEvent callback to the tcgscan-browse package (search ran, result count), then consume it in tcgscan-app. Per tcgscan/AGENTS.md rule 3 that is a package release plus a commit-pin bump in each app — not a local interception, which the code comment there explicitly warns against.

### account.created counts submitted upgrades, not completed ones `upgrade_unconfirmed` (medium, open)

Both apps fire account.created {via:'guest_upgrade'} the moment updateUser() returns, which is before the email is confirmed. An upgrade whose email is never confirmed leaves auth.users.is_anonymous = true forever - the person stays a guest and keeps their guest caps, while the stream says they made an account. On 2026-08-11, 4 users had fired the event and only 2 had confirmed: the event overstates completed conversion by 2x.

**Effect:** conversion is overstated; the guest population is understated by the same people

**Fix:** emit a second event on confirmation (auth.confirmed, or account.created {via:'guest_upgrade_confirmed'}) so submit and complete are separable in the stream. Until then the funnel reads completion from ground truth (auth.users.is_anonymous + analytics_sessions.upgraded_at), which is why that stage is labelled as such.

### Signed-out visits cannot be excluded `anon_visitor_exclusions` (medium, open)

Exclusions key on auth identity: email/uid always, IPs only for anonymous AUTH users. Doggle and pickleague visitor sessions have no auth user at all, so our own signed-out browsing counts as real traffic in their behavioural numbers. Signed-in dev traffic is still excluded normally, and michi/tcgscan are unaffected (their guests are anon auth users, IP exclusion applies).

**Effect:** doggle/pickleague visitor counts are overstated by however much we browse our own public pages signed out.

**Fix:** Either add a device_id exclusion list once dev devices are known, or browse the public pages signed in. Until then read visitor spikes next to the deploy/QA calendar.

### Doggle OAuth signups fire no account.created `doggle_oauth_signup_untracked` (low, open)

account.created fires from the email/phone signUp wrappers in doggle's data/auth.ts. An OAuth (Google/Apple) signup never passes through them, so it emits only auth.login plus the session claim (upgraded_at). The doggle signup funnel stage carries this caveat.

**Effect:** doggle signups are undercounted by the OAuth share; the 'signed in on that visit' stage is the honest ceiling.

**Fix:** Fire account.created from the OAuth return path when the auth user was created moments before, mirroring michi's handling of the same ambiguity.

### A Doggle email signup leaves no event anyone owns `doggle_email_signup_unattributed` (medium, specced)

Found 2026-10-17 from a real signup. With email confirmation on, supabase.auth.signUp returns the new user but no session, so the client is still anon: account.created is written with user_id null, the live session is never claimed (analytics_claim needs a JWT), and when the person confirms they arrive in a new session. auth.users is the only place the account exists. Phone signups are unaffected because they get a session at once. A QR campaign code merged onto that account.created belongs to nobody, so campaign attribution for confirmed-email signups is lost too.

**Effect:** the digest names the account from auth.users and the Account created event under nobody; campaign claims undercount email signups

**Fix:** doggle/ANALYTICS-SIGNUP-ATTRIBUTION.md: carry data.user.id as props.account (and pending_confirmation) on account.created in app/src/data/auth.ts. When live rows carry it, scripts/events.mjs joins a null-user account.created to props.account and this moves to landed, then fixed on the first proven row.

### The two emitters have stopped being mirrors at the cap gates `tcgscan_cap_gate_parity` (medium, specced)

AGENTS.md in ../tcgscan requires michi-maker/src/lib/analytics.ts and tcgscan-app/src/lib/analytics.ts to differ only in APP, the storage key and michi's Json cast, on the stated grounds that a gap closed in one app is worse than the gap. Since 2026-08-27 they differ in more: michi's cap.gate_shown carries `as` (dialog | toast | inline), `is_guest` and `offer` (trial | upgrade | signin | toast); its cap.gate_dismissed takes an object with `via` (not_now | close | navigate) rather than two positional args; and it emits trial.start_click plus a trial.start_failed that carries surface and a refused/rpc_error reason. tcgscan-app has none of it, and its cap gates still route through lib/gate-prompt.ts rather than a useCapGate.

**Effect:** any cross-app cap or trial comparison silently compares a segmented michi against an unsegmented tcgscan; every michi-only prop reads as absent rather than as not-collected

**Fix:** Port the emitter additions verbatim (they are typed optional precisely so the tcgscan copy stays a valid subset), then give tcgscan-app the useCapGate + CapGateDialog pair so its walls are paced and instrumented at one chokepoint instead of nine. Until then, read `as` / `offer` / `via` as michi-only and never as a fleet number.

### Doggle and Pickleague emitted nothing about the product `doggle_product_blind` (blocking, landed)

Both native apps declared exactly four event names - session.start, page.view, auth.login, account.created - which is auth and navigation plumbing and no product at all. Over the 30 days to 2026-09-04 doggle's own tables recorded 132 points_ledger rows across 16 people, 31 dog_place_checkins across 5, 17 walks across 5, 6 badges and 4 dogs; the stream saw three accounts and no actions. Every 'why did they stop' question was unanswerable, and the coverage panel read 100% throughout because coverage is fired/declared and almost nothing was declared.

**Effect:** understated every behavioural question about doggle to nothing - the app looked fully instrumented while reporting no behaviour

**Fix:** Landed 2026-09-04 in doggle/app: prompt.shown / prompt.answered (the michi vocabulary verbatim, so the existing asks rollup reads them), push permission + token + open, location permission by scope, walk start/end/cancel, checkin create/out/failed, and discover.tab. Promote to fixed on the first observed row of each family, not on the code reading correctly - that is the mistake trial_awareness made.

### account.created fires when Google sign-in STARTS, so an abandoned OAuth hop counts as a new account `account_created_fires_on_oauth_start` (high, landed)

Found 2026-10-29 when the owner asked who the three Reddit-session signups were. michi-maker src/store/auth.tsx tracked account.created { via: oauth | guest_upgrade } right after signInWithOAuth / linkIdentity returned, before the browser left for Google, under the GUEST uid and session. CORRECTED the same evening: the hops were not abandoned. Two of the three (15:10 and 18:42 PT) completed six seconds later as a NEW auth.users row with a new uid and a new analytics session whose landing_route is /auth-callback, so linkIdentity did not link onto the anonymous row: the guest uid is orphaned with zero identities, the guest binder does not follow (the 18:42 guest placed 4 cards and the account owns 0 binders), and the campaign code on the guest session never reaches the account. account.created under the guest uid therefore cannot be joined to the account by uid; only the timestamp ties them.

**Effect:** every campaign-to-signup join by uid or session reads zero for OAuth signups from a guest session, which is the whole Reddit funnel; the event-stream signup count is right in total but attributed to the wrong uid

**Fix:** TWO HALVES. (a) Timing: fire on the return, not the tap (landed, below). (b) Continuity: the guest-to-account upgrade must either really link (linkIdentity onto the anonymous uid, so uid, binders and session survive) or carry the campaign across the hop (persist landingCampaign beside lib/authReturn.ts and put it on the new session.start and on account.created) and re-home the guest binder; until (b) lands the studio joins a Reddit guest session to its account by session end within 10 seconds of auth.users.created_at, and says so. Original ask: Fire account.created on the RETURN: in auth-callback.tsx (web) and the native deep-link handler, when the restored session is non-anonymous and auth.users.created_at (or identities.created_at) is within the last few minutes; emit auth.oauth_start { provider, guest } at the current call site instead so the hop itself stays measurable. Until then the studio should count accounts from ground truth: auth.users where is_anonymous=false joined to the guest session by uid, not from account.created rows whose user is still anonymous. landed 2026-10-29 michi-maker bf6844e (development, not deployed): the tap is auth.oauth_start { provider, guest }; account.created { via, provider } fires from the auth store onAuthStateChange (web and native alike) when the returned session carries a non-email identity created within the last ten minutes (via oauth when the user row is as new, guest_upgrade when the identity was linked onto an older anonymous row), once per uid per page life; older identities record auth.login as before. Rows before that deploy keep the old meaning: an account.created with via oauth/guest_upgrade whose user is still anonymous is an abandoned hop. fixed on the first post-deploy OAuth signup whose user has an identity.

### Checkout clicks were forked, partial and unregistered `checkout_intent_blind` (high, landed)

Three faults at once. The event name differed between the apps by one character (offer_checkout_start vs offer.checkout_start), so no cross-app question could be asked. Only one of the three michi call sites and one of the two tcgscan ones emitted anything, so bundle upgrades and binder-PDF purchases reached Stripe silently. And all of it - plus tcgscan's IAP pair and michi's print.preview - was unregistered in this studio, arriving as unrecognised and counted by no report.

**Effect:** understated checkout intent by an unknown amount and made it unjoinable across the two apps

**Fix:** Landed 2026-09-23. startCheckout() in both apps emits offer.checkout_start and, on a failed URL mint, offer.checkout_failed; every caller passes a `surface`. Six names registered. Promote to fixed once a checkout_start is observed from a surface other than offer_cards - that is the half that was invisible.

### The daily puzzle emitted nothing `puzzle_blind` (high, landed)

/daily, its home-card invitation, the opt-in preference and every guess shipped with zero track() calls. Whether anyone was offered it, accepted it, opened it, guessed, or solved it was entirely invisible - the only trace was page.view on /daily, which cannot tell a first look from a return to a solved puzzle and says nothing about play.

**Effect:** made every question about the puzzle unanswerable

**Fix:** Landed 2026-09-24: offer_shown, choice, opened, guess_submitted, solved and guess_failed, with ?from= on the card and rail links so entry point is attributable. Promote to fixed on the first observed puzzle.solved - that is the end of the chain and proves every link before it.

### Session length is a floor, not a duration `session_end` (medium, landed)

last_seen_at is bumped opportunistically and throttled to 60s, and only when an event fires. There is no unload/background hook, so a session that ends after a long read records the timestamp of its last tracked action instead. Every duration is an underestimate, and single-event sessions read as zero seconds.

**Effect:** understates session length

**Fix:** flush a last_seen_at write on web 'visibilitychange'/'pagehide' and on RN AppState 'background'.

### Nothing records failure `no_error_events` (medium, landed)

No event marks a failed scan, a rejected CSV, a search with no results, or a checkout that errored. Every funnel measures only the happy path, so a stage that drops off cannot be distinguished between 'lost interest' and 'it broke'.

**Effect:** hides the reason for every drop-off

**Fix:** track('<feature>.failed', { reason }) on the error branches that already exist.

### Campaign codes ride on landing_route and account.created `qr_campaign_capture` (medium, landed)

The emitters keep an allowlisted ?code/utm_* query on the first page.view (stored in landing_route) and merge the code into account.created props; all four apps landed the change 2026-08-13. Verified end-to-end against real rows in dev the same day: a fresh-context scan wrote landing_route='/welcome?code=...' plus device_id on michi, and 'Landing?code=...' plus the heartbeat/claim RPCs on doggle (the claim exercised as an authenticated JWT and reverted). Two bugs were found and fixed on the way: the fresh-visitor buffer wipe and the RLS select-gating no-op. What remains unproven is only production: the app code must deploy, and a printed code must be scanned for real.

**Effect:** until a real scan lands, a zero in the campaigns panel means 'not verified end-to-end', not 'the card show produced nothing'.

**Fix:** Deploy the app changes (migrations are already applied), then scan a printed code against production and confirm the session row carries code=<campaign>; then mark fixed.

### The feedback page counted sends and nothing else `feedback_unmeasured` (medium, landed)

/feedback shipped emitting one event, feedback.submitted. A send that never landed was silent in all three of its failure modes, and there was no impression event at all - so the submit count was a numerator with no denominator, which reads as a triumph off six openings and a problem off six hundred.

**Effect:** made the response rate unknowable in either direction, and hid every failed send

**Fix:** Landed 2026-09-22 in michi: feedback.shown once per form mount, and feedback.failed with the repo's own reason enum (no-session | rate-limited | error) at both the classified and the thrown paths.

### The binder editor's tools emitted nothing, and card.add did not say how `michi_editor_tools_untracked` (medium, landed)

Found 2026-10-22 answering 'how is @cardorg making binders?'. Every pick in the pocket picker, whether from a text search, a set, a theme or Similar, wrote card.add { source: 'manual' }; the picker's set browser fired no card.search at all (the kit has no onSearch / onSetChange callbacks, and card.search fired only from home and My binders). Add page, duplicate, delete, reorder, grid size, background, styling, pocket moves, clears, merges, finishes, the tray, share-link copy, print downloads, stock art and the rename dialog all had no event. The answer came from binder_slots created_at and card ids resolved against the catalogue.

**Effect:** the journey view under-describes editing sessions: a 144-card night reads as 149 identical card.add rows and page views; which tools are used, and which are never touched, was invisible

**Fix:** Landed 2026-10-22 in michi-maker (commit after 63d450a): card.add.via from the kit's browseState at pick time, and one event per completed tool use in the store methods (see _editorToolsDoc). Promote to fixed on the first observed card.add with via = 'browse_set' from a non-excluded account; that is the exact row the question needed.

### A handful of events carry no props `props_thin` (low, landed)

Assessed against the code, not the recorded rows — the sample in the database is small enough to be misleading. Most call sites are already well instrumented: card.search carries kind, scan.capture carries mode and cards, csv.import carries cards, card.add carries source and count, account.created carries via, binder.add carries isDemo. The bare ones are demo.print, demo.tricolor_search, demo.csv_import, card.open, trial.start and the four collection.* events, so 'which demo precedes a signup' and 'which surface sold the trial' cannot be segmented.

**Effect:** limits segmentation on those events only; biases no count

**Fix:** add a small props object at those call sites; ids and counts only, per the no-PII rule in lib/analytics.ts.

### No acquisition source `referrer` (low, landed)

Nothing records how a session arrived — no referrer, no UTM capture. Marketing spend cannot be attributed to activation or trials. DEFERRED by Brian on 2026-08-06, for a real reason rather than as a backlog punt: michi-maker/src/app/legal/privacy.tsx promises first-party records of 'which pages you open and product actions', and referrer/UTM are neither. Capturing them means changing that disclosure first, in both apps.

**Effect:** no attribution possible

**Fix:** UTM capture landed 2026-08-14 (allowlisted code/utm_* into landing_route). Referrer landed 2026-10-29 on michi web (owner: turn Referrer capture on): session.start props.referrer = document.referrer trimmed CLIENT-SIDE to origin + pathname, dropped when same-origin, with michi-maker/src/app/legal/privacy.tsx updated in the same commit. Deliberately a session.start prop rather than a new analytics_sessions column: no migration, and the studio already reads session.start. tcgscan-app does not capture referrer yet. fixed when the first non-excluded session.start carries a referrer.

### No outbound TCGplayer or eBay click is recorded anywhere we can read `affiliate_clicks_blind` (medium ROOT CAUSE (michi session, 2026-10-29 21:13 PT): the guests never called linkIdentity. The account sheet opened on the Sign in tab for guests and link is true only on the Create tab, so every guest Google tap ran signInWithOAuth (new uid, new session, binder left behind). 56e656f opens a guest on Create (live in production 5873b67 ~21:20 PT): the tap now links onto the anonymous uid and account.created reports via guest_upgrade on the same uid. Continuity half landed in 7bc1d40 (development, not deployed): see _authHopDoc for from_uid / from_session. Remaining by design: a guest who flips to Sign in and uses Google gets another uid and leaves the guest binder behind. fixed when a post-7bc1d40 Reddit session.start carries utm_source and an account.created the same minute carries its from_session. MIGRATION 2026-10-29 23:30 PT (06:30 UTC 10-30): 33 orphaned guest binders, 441 cards, were re-homed onto 32 accounts by michi-maker scripts/zz-rehome-orphans.mjs (ledger in michi-maker/state, not here). Only binders.owner_id changed, updated_at was bumped to the move, created_at was not, and every moved binder has binders.cap_exempt = true, so a per-account binder or card count that jumps at that hour is this migration; binders-created-per-day is untouched. 13 weaker matches were dropped for good. 7bc1d40 is live since 22:50 PT 10-29., landed)

Found 2026-10-28 when the owner asked whether anyone had clicked an affiliate link. michi-maker (browse card actions, the binder price label, home sealed tiles), tcgscan-app (five eBay call sites across browse, collection and the card page) and the shared tcgscan-browse kit (Recent and Upcoming feed) all open the URL with Linking.openURL and fire no event. The URLs carry the affiliate parameters, so Impact and the eBay Partner Network see the clicks and the sales, but by subId1 / customid only - no user, card, session or preceding action - and nothing joins to the studio.

**Effect:** every monetization question about buy intent (did a real person click out, from which surface, after what) reads as zero; the zero is blindness, not disinterest

**Fix:** tcgscan/ANALYTICS-AFFILIATE-CLICKS.md: one affiliate.click event with network / surface / item / id / affiliate props at every call site, and an onOutboundClick hook on configureBrowse so the kit can report without importing either app. landed 2026-10-29: tcgscan-browse b407919 (v0.9.35, the hook), michi-maker 51133a5 (browse, binder_label, home_sealed, recent_feed) and tcgscan-app ab36440 (browse incl. the card/sealed detail pages, portfolio, scan, recent_feed; PriceCharting as a third network, affiliate always false). Not yet deployed: michi web is a manual deploy-web.ps1, tcgscan ships by EAS/OTA. fixed on the first row from a non-excluded account.

### A binder open does not say what carried the visitor there `share_attribution` (low, deferred)

CORRECTED 2026-08-06. This was first written up as blocking, on the reasoning that a shared-link arrival was unrecordable. That was wrong, and Brian caught it: page.view already carries props.route = /binder/<uuid>, so the binder id is in the data, and joining it to binders.owner_id separates a visitor from the owner reading their own binder. The whole channel is measurable from rows that already exist — see the shares lane, which needed no app change. What genuinely remains is narrower: the route cannot say HOW someone arrived, so a link from a friend and a click from /discover are identical. 'Arrived cold' (a binder open as the account's first ever action) is the proxy, since in-app browsing does not produce that.

**Effect:** channel volume is measurable; only the referring surface is unknown

**Fix:** not scheduled — deliberately. Distinguishing the two would need either a share token in the URL, which puts a tracking parameter in a link people paste to friends, or referrer capture, which is deferred for the privacy-copy reason under `referrer`. The share.* events registered in the taxonomy stay planned rather than specced: they would add sharer-side intent (made public, copied the link), which is a different question from arrivals and is not blocking anything.

### No impression event for the PRO trial offer `trial_awareness` (blocking, fixed)

TrialCta renders the 'Start free 14-day PRO trial' button but emits nothing until it is pressed, and it returns null for anyone not eligible. The offer also appears outside /plans (michi's PrintPlaceholdersSheet), so a pricing page view neither implies nor is required for seeing it. Awareness is not measured, so the funnel's awareness stage reads zero — that zero is the gap, not a finding. Pricing-page views in the Pages table are the interim proxy, and they are a different and smaller set.

**Effect:** understates awareness — currently makes it unmeasurable

**Fix:** track('pro.offer_shown', { surface }) once per mount on the rendering path only (never the return-null path), plus pro.offer_declined on dismissal and a surface prop on trial.start. Both apps' components/monetization/TrialCta.tsx. Note this counts ELIGIBLE impressions only, which is the right denominator for offer conversion and the wrong one for audience awareness.

### Cap gates emit nothing, so upgrade intent is invisible `cap_gates_blind` (blocking, fixed)

Every tier limit in tier_caps can stop a user — binders, pagesPerBinder, artUploads, cardScansPerMonth, collections, cardsPerCollection — and none of them emit an event when they do. The only monetization impression the stream has is pro.offer_shown, which fires from TrialCta; a gate that refuses an action without rendering that button is invisible. Hitting a cap is the highest-intent moment the product has, and it is the one moment the stream cannot see.

**Effect:** understates upgrade intent to exactly zero — every cap hit ever is unrecorded

**Fix:** Emit cap.gate_shown { limit, surface, tier, used, cap } once per gate impression, where `limit` is the tier_caps limit_key verbatim (pagesPerBinder, binders, artUploads, cardScansPerMonth, collections, cardsPerCollection) so it joins to the cap with no lookup table. Emit cap.gate_dismissed { limit, surface } when the user backs out without acting. Where a gate already renders TrialCta, pass the SAME surface string so cap.gate_shown, pro.offer_shown and trial.start share one attribution key and the gate-to-trial funnel is a join rather than a guess. Specced in ../tcgscan/ANALYTICS-CAP-GATES.md.

### landing_route was never written — the update was never sent `landing_route_broken` (high, fixed)

Root cause found and fixed 2026-08-06 (michi-maker e07d2e1, tcgscan-app 7a979a8). Both apps wrote it through a bare `void supabase.from(...).update(...)`. supabase-js returns a PostgrestFilterBuilder, which is a LAZY thenable: it only issues its HTTP request when something calls .then(). `void builder` builds the query and drops it — no request, no error, nothing to catch. The sites that work (touchSession, and the guest-upgrade branch of resetSessionUser) all await, which is exactly why last_seen_at advanced normally while landing_route stayed null on all 91 sessions: same table, same policy, same session, different call shape. flushLastSeen had the identical defect, so the session_end fix was also silently doing nothing on the visibilitychange path. Not permissions: RLS grants authenticated UPDATE on auth.uid() = user_id, column-level UPDATE covers landing_route, and the guard trigger does not touch it.

**Effect:** was: entry point unknown for every session, and session tails understated on tab-hide

**Fix:** FIXED — verified in production 2026-08-08: 30 of the 58 sessions started in the preceding 48h carry a non-null landing_route, where every one of the 91 sessions before the fix was null. The remainder are sessions that never recorded a page.view (landing_route is backfilled from the first one), not a residual failure.

### A guest session is rewritten to look like it never was one `guest_upgrade` (medium, fixed)

The conversion event itself DOES exist: both apps emit account.created with props.via = 'guest_upgrade' (michi store/auth.tsx:309,348; tcgscan store/auth.tsx:198,266,283). What is lost is the session. resetSessionUser() patches analytics_sessions.is_guest in place when a guest signs up mid-session, so the row retroactively claims it was always an account. Sessions cannot be split into 'started as guest' and 'started signed in', and the session-level conversion rate is unrecoverable.

**Effect:** guest-started sessions are undercounted; the conversion count itself is correct

**Fix:** stop mutating is_guest — make it mean 'started as a guest' and add an upgraded_at column set at the transition, guarded by a trigger so a future client cannot regress it.

### A guest who clears storage becomes a new person `guest_device_churn` (medium, fixed)

analytics_sessions has no device column, so identity for an anonymous user is only as durable as the Supabase session in storage. A reload keeps the same anon uid (persistence works - 5 michi anon uids span multiple days, one has 10 sessions), but cleared site data, incognito, a second browser or a reinstall mints a fresh uid with no join key to the old one. Guest counts are therefore an upper bound on guest PEOPLE.

**Effect:** guest people are overstated; every rate with guests in the denominator is understated

**Fix:** add analytics_sessions.device_id - a random opaque UUID generated once at first launch, persisted in localStorage/AsyncStorage, never regenerated on sign-out or upgrade. Specced in ../tcgscan/ANALYTICS-GUEST-DEVICE-ID.md.

### Desktop editor pocket-menu actions were unclickable (Replace, Fill page, Similar, More) `michi_desktop_pocket_menu_dead` (medium, fixed)

Reported by Michi-Maker 2026-11-12 (MIC-017): a regression from michi a6444a5 made desktop pocket-menu buttons fall through to the card. WINDOW: from production promote e683833 (deploy.live 2026-11-11 08:02:10 UTC; the earlier promote daae6a9 did not contain it) until 3281a85 (fix 8009edd, deploy.live 2026-11-12 04:33:47 UTC, queue b6e397), about 20.5 hours. NOT dev-flagged: every desktop (wide, non-phone) editor user, guests included. Phones use the Pocket sheet and were unaffected. Michi confirmed the fix on production with real mouse clicks at 1280 px.

**Effect:** a zero or a dip in desktop autofill.open, complete_open and other menu-started actions inside the window means 'could not', not 'did not want to'. Do not read it as demand; compare desktop vs phone, and exclude the window from before/after comparisons of the editor tools.

**Fix:** Fixed by 8009edd (production 3281a85, 2026-11-12 04:33:47 UTC). No event changes.

### trial.start_click is shipped but has never fired `trial_click_unproven` (important, fixed)

Until 2026-08-31 a press of the trial button left nothing behind unless the RPC answered: 'they never pressed' and 'they pressed and it did not come back' were the same silence (the failure class trial_start_dropped was written about). trackTrialStartClick now fires before the RPC in both TrialCta call paths, but the build carrying it reached production on 2026-08-31 19:23 UTC - dated by the first cap.gate_shown row carrying the `offer` prop, which shipped in the same change. So the 'Pressed start' stage has about a day of coverage and has never recorded a row.

**Effect:** the stage cannot yet distinguish 'nobody pressed' from 'we were not watching'. Read the OUTCOME from ground truth instead, which does not have this hole

**Fix:** Nothing to build - wait for traffic. Promote to fixed on the first observed trial.start_click. A continued zero once the stage has a few weeks behind it IS a finding, and a strong one, because the outcome it would explain is already established below.
