# Landing page inspection (docs/design/landing.html)

Source: Google Stitch export, 31,001 bytes, 470 lines. Not modified.
`docs/design/today.html` **does not exist**. No Today dashboard export is available; none has been invented.

## Layout and sections
1. Sticky top bar (paper, bottom border), logo image, nav, auth buttons, mobile menu toggle.
2. Hero: 12-col grid, title + paragraph + two buttons (left), image (right), 4:3.
3. Farm facts strip: one bordered white panel, 4 cells.
4. Feature "Keep every record in one place": text + checklist left, image right.
5. Feature "Know your feed, health and money": a "Daily checks" illustrative panel left, text right (reversed order on mobile).
6. Feature "Sell and deliver from the same system": text left, image right.
7. "Who uses it": 4 bordered cards (managers, house staff, drivers, customers).
8. Closing call to action panel.
9. Footer (pine): logo, contact column, links column, bottom line.

Container `max-w-7xl`, padding 16px / 24px at lg. Sections divided by `border-t border-border`.

## Navigation and links
- Desktop (lg+): Features (#features), Who uses it (#who-uses-it), Contact (#contact); buttons "Sign in", "Create customer account".
- Below lg: hamburger toggles a panel with the same links; closes on link click; `aria-expanded` and `aria-controls` are set.
- Hero CTAs: "Staff sign in", "Order from the farm". Closing CTAs: "Staff sign in", "Create customer account".
- Hrefs are Stitch-relative file paths (`../sign-in/SignIn.html`, `../create-customer-account/CreateCustomerAccount.html`, `Landing.html`). They must be rewritten to routes `/login`, `/register` and `/`.

## Typography
Public Sans 400/500/600/700 via Google Fonts. Custom sizes: hero 48/56 (mobile 32/40), landing-section 32/40 (mobile 24/32), body-lg 16/26, plus the app scale (page-title, section-title, body-md, table-header, numeric-stat, label-md, label-sm). `tabular-nums` on figures.

## Responsive behaviour
Single breakpoint family: grids collapse to one column below lg; facts strip 1 / 2 / 4 columns (base / sm / lg); who-uses-it 1 / 2 / 4 columns (base / md / lg); mobile menu below lg.

## Images (all hosted on lh3.googleusercontent.com/aida, Stitch AI-generated)
| Use | Alt text |
|---|---|
| Logo (top bar and footer) | Ziwani Management |
| Hero | Farm worker holding a clipboard inside a poultry layer house in Meru |
| Feature 1 | Two poultry farm staff members with a tablet beside trays of fresh brown eggs |
| Feature 3 | Delivery driver standing beside a white delivery van loaded with egg crates |

These are AI-generated and carry temporary Google-hosted URLs. They are **not** photographs of Ziwani. Do not hotlink in production, and do not present them as the real farm. Phase 1 will use neutral placeholders or clearly marked illustrative images until real photos are supplied.

## Placeholder or unverified content
| Item | Value in file | Status |
|---|---|---|
| Phone | +254 700 000 000 | Placeholder. Make configurable. |
| Email | orders@ziwanifarm.co.ke | Unverified. Make configurable. |
| Houses stat | `[number]` | Unfilled placeholder. Remove or drive from real data. |
| "Layers, Broilers, Kienyeji" flock types | text | Unconfirmed. Needs owner confirmation. |
| "Eggs, Broilers, Manure" products | text | Matches the brief, confirm. |
| "Daily checks" panel (low stock, Newcastle booster, paid order) | text | Illustrative sample only. Label as an example. |
| Claims: "Confirmed payments update farm income automatically", "nothing is counted twice" | text | Describe future features, so do not ship until Phases 4-5 exist. |
| Logo | Stitch-hosted image | Real brand logo needed. |

## Design tokens: extracted vs reconciled
| Token | Landing file | Approved / reconciled | Note |
|---|---|---|---|
| pine | #0D3B26 | **#1F4D3A** | Spec |
| pine-hover | #072718 | #053826 | From earlier approved Stitch token set (assumption) |
| pine-muted | #235A40 | #3A6753 | From earlier approved set (assumption) |
| paper | #F6F4EE | #F6F4EE | Same |
| paper-hover | #E6E4DC | #E4E2DD | Earlier approved set |
| ink | #13221A | #13221A | Same |
| ink-muted | #4A5C52 | #4A5C52 | Same |
| ink-subtle | #66786E | #6C7A73 | Earlier approved set |
| grain-amber (+tint/text) | #E8A317 / #FFEEDA / #7F5700 | same | Same |
| brick (+tint/text) | #B3402A / #FFEDE9 / #87200E | same | Same |
| field | #2D8A4E | **unresolved** | Earlier set had #5E8C61. Pick one. Landing value kept for now. |
| field-tint / field-text | #E8F5EC / #14592C | #EBF3EC / #24502B in earlier set | Unresolved with `field` |
| border | #D8D6CC | #D8D6CC | Same |
| border-strong | #A9A69C | #ACAAB6 (earlier) | Minor, keep landing |
| surface-subtle | #F2F0E8 | #F3F1EB (earlier) | Minor |
| secondary #22B14C, on-secondary | bright green | **drop** | Off-brand, unused in markup |
| Radius | control 6, panel 8 | same | |
| Spacing | xs4 sm8 md12 lg16 xl24 2xl32, sidebar 240, topbar 60, bottombar 64 | same | |

Inconsistencies to fix when porting:
- Primary buttons use `hover:bg-grain-amber` in the top bar but `hover:bg-pine-hover` in the hero. Standardise on pine-hover. Amber is reserved for the "Add" action.
- `focus:ring-pine` on pine buttons is nearly invisible. Use a visible offset ring.
- Tailwind CDN build, so it must become a compiled Tailwind build.
- Several Stitch `data-*` attributes should be dropped.
