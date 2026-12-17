# JETTYFLOW
## Jetty & Barge Operation Management System
### FINAL WORKING VERSION — DECEMBER 2026

## 1. Project Identity

Official application name: **JETTYFLOW**

JETTYFLOW is a web-based application for managing jetty operations, barge activities, operational events, loading progress, and Daily Activity Reports.

The system must support Jetty 1 and Jetty 2, with the ability to add more jetties in the future.

## 2. Jetty Management

- Separate operational records for Jetty 1 and Jetty 2.
- View barge activity history for each jetty.
- Search records by barge name, date, and jetty.
- Store berthing and loading timelines.
- Keep historical records accessible.

## 3. Barge Berthing Information

Record the following events:

- ARV — Arrival at Jetty.
- A/S — Alongside.
- HCI & IDS.
- COMM — Commenced Loading.
- COMP — Completed Loading.
- FINAL DRAFT.
- CSOF.

Record the date and time of each event, together with barge, tugboat (TB), and barge (BG) information.

## 4. Operational Activity & Event Tracking

The system must understand operational messages in Indonesian and English, including informal messages, abbreviations, spelling variations, and operational shorthand.

Examples:

- Stop loading due to heavy rain.
- Stop loading due to crew overshift.
- Stop loading due to barge shifting.
- Stop loading due to material out of stock.
- Stop loading due to foggy weather.
- Stop loading due to equipment or conveyor problems.
- Continue loading.
- Continue loading Gunung ke 4.

Each event should store:

- Jetty.
- Barge, when available.
- Date and time.
- Event category.
- Original message.
- AI interpretation.
- Event status: Ongoing, Resolved, or Needs Review.
- Resume time, when confirmed.
- Downtime duration, when sufficient information is available.

AI must not invent missing information. Uncertain information must be marked for review.

## 5. Barge Shifting & Gunung Tracking

This is a mandatory feature for both Jetty 1 and Jetty 2.

Example:

JETTY 2

07:50 Stop Loading Barge Shifting  
08:00 Continue Loading Gunung ke 

> Note: this document arrived cut off in the middle of section 5 ("Continue Loading Gunung ke"). The rest is still to be supplied by the owner.
