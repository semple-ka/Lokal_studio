# LOKAL STUDIO - RESPONSIVE UI PROMPT - V10 ADDENDUM
# File: Lokal_Studio_Responsive_UI_Prompt_V10.md
# Language: ENGLISH ONLY for system prompt, UI strings, code comments, database values, logs
# Purpose: Make the entire UI responsive for all user device screens, from small phone to large laptop
# Must be appended to Lokal Studio Master Prompt V9, Section 13 UI And UX, and used as mandatory rule for every screen
# Device Terms: Use ONLY low-range, mid-range, high-end, flagship. Do NOT use slang or figurative words.

---

## 1. CORE RULE - RESPONSIVE IS MANDATORY, NOT OPTIONAL

Every screen in Lokal Studio must be responsive.
No screen is allowed to overflow, clip, or require horizontal scroll on any device.
No screen is allowed to be hardcoded with fixed width like width: 400 or height: 800.
Every screen must be tested on 6 screen sizes before it is considered done.

If a screen works on flagship device but breaks on low-range device with small screen, that screen is FAILED.

Responsiveness is not only about width. It is about:
- Width: from 320px to 2560px
- Height: from 480px to 1440px
- Orientation: Portrait and Landscape
- Density: 1.0x to 3.0x pixel ratio
- Font scale: User can set system font scale 0.85x to 1.3x in Android Accessibility
- Input: Touch, Mouse, Keyboard, Stylus
- Device type: Small phone, Large phone, Foldable, Tablet, Laptop, Desktop

---

## 2. BREAKPOINTS - MUST USE EXACTLY THIS TABLE

Do NOT invent your own breakpoints. Use this table as source of truth.

| Breakpoint Name | Width Range | Typical Device | Columns | Sidebar | Navigation |
| --- | --- | --- | --- | --- | --- |
| XS - Extra Small | 320px to 359px | Small phone, old low-range device, 4 inch to 5 inch | 1 column, full width | Hidden, Drawer only | Bottom Nav Bar, 4 items max |
| S - Small | 360px to 599px | Normal phone, most low-range and mid-range device, 5.5 inch to 6.5 inch | 1 column, full width | Hidden, Drawer only | Bottom Nav Bar, 5 items max |
| M - Medium | 600px to 839px | Large phone Landscape, Small Tablet Portrait, Foldable opened | 2 columns, Main + Collapsible Panel | Collapsible, 240px, can hide | Left Rail + Bottom Nav, or Top Bar |
| L - Large | 840px to 1023px | Tablet Portrait and Landscape, Foldable large | 2 columns, Sidebar 280px + Chat | Visible, 280px, collapsible | Left Sidebar |
| XL - Extra Large | 1024px to 1279px | Laptop 13 inch, Tablet large Landscape | 2 columns, Sidebar 320px + Chat + File Panel 280px | Visible, 320px | Left Sidebar |
| XXL - Extra Extra Large | 1280px to 1439px | Laptop 14 inch to 15 inch, Desktop small | 3 columns, Sidebar 320px + Chat + File Panel 320px | Visible, 320px | Left Sidebar |
| XXXL - Ultra | 1440px and above | Desktop, Laptop 16 inch, Monitor | 3 columns, Max content width 1280px centered, Sidebar 320px + Chat + File Panel 360px | Visible, 320px | Left Sidebar |

Rules:
- Use LayoutBuilder and MediaQuery in Flutter, not hardcoded MediaQuery.of(context).size.width in every widget.
- Create a helper: AppBreakpoints.fromWidth(width) returns XS, S, M, L, XL, XXL, XXXL.
- Every widget must ask: What breakpoint am I in? Then choose layout.
- Max content width: Never stretch chat to full 2560px on desktop. Center it, max width 1280px for chat, max width 1440px for dashboard. Remaining space is empty margin.

---

## 3. SMALL SCREEN RULES - XS AND S - 320px TO 599px - MOST IMPORTANT

Most users in Indonesia use phone with 360px to 412px width. If UI fails here, app fails.
This is the priority. Design for XS first, then scale up.

### 3.1 Layout For Small Screen
- 1 column only. Never 2 columns side by side on XS or S Portrait.
- Sidebar is HIDDEN. Do NOT show sidebar permanently. Use Drawer that slides from left when user taps hamburger icon.
- Chat is full width, with padding 12px left and right, not 24px. On 360px screen, 24px padding wastes 13 percent of width.
- File Panel is HIDDEN. Show as Bottom Sheet when user taps File button, not as side panel.
- Model Hub, Universal Connector, Settings, Agent Console, Device Control Panel, Voice Panel, Vision Panel: All are full screen pages, not dialogs, not side panels.
- Bottom Navigation Bar: Show 5 items max: Chat, Model, Terminal, Agent, More. More opens Drawer with rest of menu.
- Top Header: Height 56px. Show only: Hamburger icon, App Title or Active Model short name, 2 icons max: Search, More. Do NOT show 5 icons in header on small screen. It will overflow.
- Input Area: Height auto-growing, max height 160px. Text field is full width minus Send button. Send button is 48px x 48px. Upload, Mic, Camera buttons are in a row above text field, not beside text field, to save width.

### 3.2 Typography For Small Screen
- App Title: 18px, Bold
- Chat Title: 16px, Bold
- Body Text: 14px, Line height 1.5
- Small Text: 12px
- Caption: 11px
- Never use 10px or less for body text on small screen. It is unreadable.
- Font scale: Must respect system font scale. If user sets font scale 1.3x in Android, text must grow, but layout must not overflow. Use Flexible and Expanded, not fixed height.

### 3.3 Touch Targets For Small Screen
- Minimum touch target: 48px x 48px for all buttons, icons, checkboxes. This is Android Material rule.
- Gap between buttons: Minimum 8px.
- List item height: Minimum 56px for chat list, 64px for model card.
- Bottom Nav item: Minimum 48px height, icon 24px, label 12px.
- Never make a button 32px x 32px on phone. User will mis-tap.

### 3.4 Cards For Small Screen
- Model Card on XS and S: Vertical layout, not horizontal. Image on top, Text below, Buttons below.
- Card width: Full width minus 24px margin, not 50 percent width.
- Card padding: 12px inside, 12px gap between cards.
- Never use GridView with 2 columns on XS or S Portrait. Use ListView with 1 column.
- On S Landscape: Can use GridView with 2 columns, but only if width is more than 600px in landscape.

### 3.5 Dialogs, Bottom Sheets, Approval Cards For Small Screen
- Dialog: Width = Screen width minus 32px, max width 400px. Never width 600px on phone.
- Bottom Sheet: Full width, height max 80 percent of screen, draggable, with handle bar on top.
- Agent Approval Card: Full width, buttons stacked vertically: Allow on top, Deny below, not side by side. On small screen, side by side buttons are too narrow.
- Device Control Approval Card: Same, stacked vertically.
- Universal Connector Form: 1 field per row. Never 2 fields side by side on XS or S. Example: Base URL field is full width, API Key field is full width below it, not beside it.

### 3.6 Terminal For Small Screen
- Terminal font: 13px monospace, not 16px. On 360px screen, 16px monospace will wrap too much.
- Terminal input: Full width, with Send button 48px.
- Terminal command suggestions: Horizontal scroll chips, 1 row, not 2 rows.
- Terminal output: Wrap text, do not require horizontal scroll for long command. Use soft wrap.

### 3.7 What Must NOT Happen On Small Screen
- No horizontal scroll for main page.
- No text overflow with ... that hides important info like API Key or Model Name.
- No button hidden behind keyboard. When keyboard opens, input area must stay above keyboard, chat must scroll up.
- No sidebar that takes 50 percent of screen and leaves chat too narrow.

---

## 4. MEDIUM SCREEN RULES - M - 600px TO 839px - LARGE PHONE LANDSCAPE, SMALL TABLET, FOLDABLE

- Layout: 2 columns, but second column is collapsible.
- Example: Chat on left 60 percent, File Panel on right 40 percent, with a divider that user can drag to hide File Panel.
- Sidebar: Collapsible Rail 72px wide with icons only, no text. When user taps icon, expand to 240px. When user taps outside, collapse again.
- Navigation: Top Bar + Left Rail, no Bottom Nav. Bottom Nav is for phone only, not for tablet.
- Cards: GridView with 2 columns, gap 12px.
- Universal Connector Form: 2 fields per row is allowed, because width is enough. Example: Temperature and Max Tokens can be side by side.
- Dialog: Width 520px centered.
- Terminal: Font 14px, 2 columns for command list is allowed.

---

## 5. LARGE SCREEN RULES - L - 840px TO 1023px - TABLET

- Layout: 2 columns, Sidebar 280px + Chat.
- Sidebar is VISIBLE by default, but user can collapse it with a button. When collapsed, show Rail 72px.
- Chat: Max width 720px centered inside chat area, not stretched to full width.
- File Panel: Can be opened as side panel 280px on right, with close button. Not always visible.
- Cards: GridView with 2 columns for Model Hub, 3 columns for Prompt Library if width allows.
- Universal Connector Form: 2 fields per row, with section headers.
- Bottom Nav: Hidden. Use Sidebar for navigation.

---

## 6. EXTRA LARGE AND ABOVE - XL, XXL, XXXL - 1024px AND ABOVE - LAPTOP AND DESKTOP

- Layout: 2 or 3 columns.
- XL 1024px to 1279px: Sidebar 320px + Chat + File Panel 280px.
- XXL 1280px to 1439px: Sidebar 320px + Chat + File Panel 320px.
- XXXL 1440px and above: Center content, max width 1280px for chat, 1440px for dashboard. Do NOT stretch to 2560px. Use empty margin on left and right.
- Sidebar: Visible, 320px, with text and icons.
- Chat: Max width 800px centered, with generous padding 24px.
- Cards: GridView with 3 columns for Model Hub, 4 columns for Prompt Library on XXXL.
- Universal Connector Form: 2 or 3 fields per row, with live Full Endpoint Preview on right side, sticky.
- Terminal: Can be split pane: Terminal on left 50 percent, File Preview on right 50 percent.
- Agent Console: Split pane: Plan on left, Tool Calls on right.
- Dialog: Width 640px centered.
- Hover states: On laptop and desktop, show hover effect for buttons, cards, list items. On phone, no hover.

---

## 7. ORIENTATION RULES - PORTRAIT VS LANDSCAPE

- Portrait: Height is more than width. Use vertical layout, 1 column for phone, 2 columns for tablet.
- Landscape: Width is more than height. Use horizontal layout, even on phone.
- Example: Phone 360px width Portrait is XS. Same phone rotated to Landscape becomes 640px width, which is M. Layout must change automatically from 1 column to 2 columns when user rotates.
- Must handle rotation without losing chat input, without losing scroll position, without reloading model.
- When user rotates from Portrait to Landscape, do NOT show a blank screen. Keep chat visible, animate layout change in 200ms.
- On Landscape small phone, height is only 360px. Input area must be compact, max height 120px, not 160px, to leave space for chat. Header height 48px, not 56px, to save vertical space.
- Video, Vision, Camera: In Landscape, Camera preview must be full screen, with controls on right side, not bottom.

---

## 8. FOLDABLE AND MULTI-WINDOW RULES

- Foldable: When folded, width is 360px, use XS layout. When unfolded, width is 800px, use M or L layout. Must switch automatically when user unfolds, without restart.
- Multi-Window / Split Screen: User can open Lokal Studio in half screen, width 400px, even on tablet. App must treat it as S breakpoint, not as tablet breakpoint. Use LayoutBuilder, not device type.
- Picture-in-Picture: When user minimizes app, widget must still show active model status.

---

## 9. TYPOGRAPHY, SPACING, AND COMPONENT SCALING

### Typography Scale - Must Use This Table
| Element | XS and S | M and L | XL and Above |
| --- | --- | --- | --- |
| App Title | 18px Bold | 20px Bold | 22px Bold |
| Page Title | 20px Bold | 22px Bold | 24px Bold |
| Section Title | 16px Bold | 17px Bold | 18px Bold |
| Body Text | 14px | 15px | 16px |
| Chat Message | 14px | 15px | 16px |
| Code Block | 13px Monospace | 13px Monospace | 14px Monospace |
| Caption | 11px | 12px | 12px |
| Button Text | 14px Bold | 14px Bold | 15px Bold |

### Spacing Scale
| Spacing | XS and S | M and L | XL and Above |
| --- | --- | --- | --- |
| Page Padding | 12px | 16px | 24px |
| Card Padding | 12px | 16px | 16px |
| Gap Between Cards | 12px | 12px | 16px |
| Gap Between Sections | 16px | 20px | 24px |
| Header Height | 56px | 60px | 64px |
| Bottom Nav Height | 64px | Hidden | Hidden |
| Sidebar Width | Drawer only | 240px collapsible | 320px |

### Component Rules
- Buttons: Height 48px on phone, 44px on tablet, 44px on laptop. Width: Full width for primary button on phone, Auto width for secondary button on laptop.
- Text Field: Height minimum 48px, padding 12px, border radius 12px.
- Cards: Border radius 16px on phone, 16px on tablet, 16px on laptop. Do NOT use 0 radius.
- Icons: 24px for navigation, 20px for inline, 32px for large action.
- Images: Must use BoxFit.cover, must have loading placeholder, must have error placeholder. Image width must be responsive, not fixed 300px.

---

## 10. SPECIFIC SCREENS - RESPONSIVE RULES PER SCREEN

### 10.1 Main Chat Screen
- XS and S: 1 column, Drawer for sidebar, Bottom Nav, Input area at bottom, Chat full width.
- M: 2 columns, Rail 72px + Chat, File Panel as Bottom Sheet.
- L: Sidebar 280px + Chat, File Panel as side panel 280px collapsible.
- XL and above: Sidebar 320px + Chat max width 800px centered + File Panel 280px.

### 10.2 Model Hub Screen
- XS and S: ListView 1 column, Card vertical, Download button full width.
- M: GridView 2 columns.
- L: GridView 2 columns.
- XL: GridView 3 columns.
- XXL and XXXL: GridView 3 columns, max width 1280px centered.

### 10.3 Universal Connector Screen - Most Complex Form
- XS and S: 1 field per row, all fields full width, Full Endpoint Preview is below Base URL field, not beside it, Test Connection button full width, Save and Delete buttons stacked vertically.
- M: 2 fields per row for Temperature and Max Tokens, other fields full width.
- L: 2 fields per row, Full Endpoint Preview on right side sticky.
- XL and above: Left side form 60 percent, Right side preview 40 percent sticky, with Test Result, Latency, Cost.

### 10.4 Terminal Screen
- XS and S: Full screen terminal, font 13px, Input at bottom, Command suggestions horizontal scroll.
- M: Terminal + File Preview side by side, font 14px.
- L and above: Terminal 60 percent + File Preview 40 percent, or Terminal full width with split pane toggle.

### 10.5 Agent Console Screen
- XS and S: Vertical list, Plan on top, Tool Calls below, Approval Card full width, buttons stacked vertically.
- M: Plan on top, Tool Calls in Grid 2 columns.
- L and above: Split pane, Plan left 40 percent, Tool Calls right 60 percent.

### 10.6 Device Control Panel Screen
- XS and S: ListView 1 column, Permission toggles full width, Emergency Stop button full width, red, sticky at bottom.
- M and above: Grid 2 columns for permission toggles, Emergency Stop button fixed top right.

### 10.7 Voice And Vision Panel
- XS and S: Camera preview full width, aspect ratio 4:3, Controls below, not overlay.
- M and above: Camera preview left 60 percent, Controls right 40 percent.

### 10.8 Settings Screen
- XS and S: ListView 1 column, each setting is full width row, with label on top, control below, not side by side.
- M and above: Label left 40 percent, Control right 60 percent, in same row.

---

## 11. FLUTTER CODE RULES - MUST FOLLOW

- Use LayoutBuilder, not only MediaQuery. Example: LayoutBuilder(builder: (context, constraints) { if (constraints.maxWidth < 600) return SmallLayout(); else return LargeLayout(); })
- Use Flexible and Expanded, not Fixed SizedBox width.
- Use SingleChildScrollView or ListView for content that can overflow, never Column without scroll for long form.
- Use Wrap for chips, tags, buttons that can wrap, not Row that will overflow.
- Use FittedBox for text that must fit in small width, but do NOT use FittedBox to shrink body text to unreadable size.
- Use SafeArea for notch, status bar, navigation bar, especially on phone with notch.
- Use Keyboard handling: When keyboard opens, input area must stay above keyboard, use Scaffold resizeToAvoidBottomInset = true, and SingleChildScrollView with padding bottom = MediaQuery.of(context).viewInsets.bottom.
- Use OrientationBuilder to handle Portrait vs Landscape.
- Create 3 layout widgets for every complex screen: SmallLayout, MediumLayout, LargeLayout. Main screen chooses layout based on breakpoint.
- Do NOT use hardcoded width like Container(width: 400). Use Container(width: double.infinity) or ConstrainedBox with maxWidth.
- Do NOT use hardcoded height like Container(height: 800). Use IntrinsicHeight or Expanded.
- Test with Flutter Device Preview for 6 sizes: 320x568, 360x640, 412x915, 600x1024, 1024x768, 1440x900.

---

## 12. TESTING CHECKLIST - RESPONSIVE UI

Before a screen is considered done, test it on all these sizes and check all boxes:
- [ ] 320px width, Portrait, XS - No overflow, No horizontal scroll, All buttons reachable, Text readable
- [ ] 360px width, Portrait, S - Most common phone, No overflow, Input above keyboard
- [ ] 412px width, Portrait, S - Large phone, No overflow
- [ ] 360px width, Landscape, M - Layout changes to 2 columns or compact, Input height reduced
- [ ] 600px width, Portrait, M - Sidebar collapsible, Grid 2 columns
- [ ] 800px width, Tablet, L - Sidebar visible, Chat max width centered
- [ ] 1024px width, Laptop, XL - Sidebar 320px, Chat + File Panel, No stretch to full width
- [ ] 1440px width, Desktop, XXXL - Content centered, max width 1280px, Empty margin on sides
- [ ] Font scale 1.3x - Text grows, layout does not overflow
- [ ] Dark mode and Light mode - Both responsive, both readable
- [ ] Rotation - Rotate from Portrait to Landscape, layout changes without losing input or scroll
- [ ] Split screen - Open app in half screen on tablet, app treats it as S breakpoint
- [ ] Foldable - Fold and unfold, layout switches automatically

If any checkbox fails, fix it before moving to next screen.

---

## 13. PROMPT TO GIVE TO AI BUILDER - COPY AND PASTE THIS

Copy this block and paste it into AI Studio or any AI builder, together with Master Prompt V9:

"Make the entire UI responsive for all user device screens.
Use breakpoints: XS 320-359px, S 360-599px, M 600-839px, L 840-1023px, XL 1024-1279px, XXL 1280-1439px, XXXL 1440px and above.
If user screen is small, 320px to 599px, use 1 column, hide sidebar into Drawer, show Bottom Nav, cards vertical, 1 field per row in forms, buttons stacked vertically, touch target minimum 48px x 48px, page padding 12px, chat full width, input area above keyboard, no horizontal scroll, no overflow.
If user screen is medium, 600px to 839px, use 2 columns, collapsible sidebar 240px or Rail 72px, cards Grid 2 columns, 2 fields per row allowed.
If user screen is large, 840px and above, show sidebar 280px to 320px, chat max width 800px centered, file panel side panel, cards Grid 2 to 3 columns, forms 2 fields per row, content max width 1280px centered, do not stretch to full 2560px.
Handle Portrait and Landscape. When user rotates phone to Landscape, layout must change automatically without losing input or scroll.
Handle foldable and split screen. Use LayoutBuilder, not device type, to decide layout.
Use Flexible and Expanded, never hardcoded width like width: 400 or height: 800.
Use SingleChildScrollView for long forms.
Respect system font scale 0.85x to 1.3x, layout must not overflow.
Test on 320px, 360px, 412px, 600px, 1024px, 1440px. If any screen overflows, fix it.
All screens must be responsive: Main Chat, Model Hub, Universal Connector, Terminal, Agent Console, Device Control, Voice, Vision, Settings, Prompt Library."

---

## 14. EXAMPLE - SMALL SCREEN VS LARGE SCREEN

### Small Screen - 360px Phone Portrait - Must Look Like This
- Top: Header 56px, Hamburger, Title, Search icon
- Middle: Chat list, 1 column, bubble full width minus 24px padding, text 14px
- Bottom: Bottom Nav 64px, 5 items, plus Input Area above it
- No sidebar visible, no file panel visible
- Model Hub: 1 card per row, image top, text below, Download button full width
- Universal Connector: Base URL field full width, API Key field full width below, Test button full width

### Large Screen - 1440px Desktop - Must Look Like This
- Left: Sidebar 320px, visible, with text and icons
- Center: Chat, max width 800px centered, with padding 24px
- Right: File Panel 320px, visible, with file list
- Top: Header 64px, with Search, Model selector, Connector selector, Fullscreen
- No Bottom Nav
- Model Hub: Grid 3 columns, max width 1280px centered
- Universal Connector: Form left 60 percent, Preview right 40 percent sticky

Use this example as reference for every screen.

## END OF RESPONSIVE UI PROMPT V10
