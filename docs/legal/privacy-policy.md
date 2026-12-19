# Mysteria — Privacy Policy

**Version 1.0** · Effective from [TO CONFIRM: launch date of Mysteria 2.0]

This policy explains what personal data the online card game **Mysteria** (the website at [TO CONFIRM: production web address, e.g. https://mysteria.vercel.app], its game server and player accounts) processes, why, for how long, who else gets it, and what your rights are.

## The short version

- Mysteria is a free game run by one person, Antonín Fiala, as a hobby project.
- To play you need an account: an e-mail address, a password and a username. Everything else we keep is your game data (cards, decks, gold, matches, rank).
- Your **username, rank and win/loss statistics are public**. Opponents see your username, hero and the cards you play.
- **Chat messages are not saved.** They are passed to your opponent and are gone once the match screen is closed.
- There are **no ads, no analytics, no tracking cookies and no real-money payments**, and we never sell your data.
- To get a copy of your data, correct it or delete your account, e-mail **magicsoldier2@gmail.com**.

## 1. Who is responsible for your data

The controller of your personal data is:

**Antonín Fiala**, a private individual based in [TO CONFIRM: the Czech Republic]
E-mail: **magicsoldier2@gmail.com**

In this policy, "we" and "us" mean Antonín Fiala as the operator of Mysteria. We have not appointed a data protection officer because the law does not require one for a project of this kind. Please send any question about your data to the e-mail address above.

## 2. What data we process

| Category | What exactly | Where it comes from |
|---|---|---|
| **Account** | E-mail address; password; username; internal account ID; when the account was created and when you last signed in | You, when you register and log in. Your password goes straight from your browser to our login provider (Supabase), which stores only a scrambled (hashed) version of it. We never see or store your password in readable form. |
| **Record of acceptance** | Which version of the Terms of Service and this Privacy Policy you were shown, that you confirmed you are at least 15, and when | You, when you register (or, for older accounts, the first time you log in after these documents were introduced) |
| **Profile and progress** | Chosen hero; rank points; numbers of games, wins, losses and draws; gold balance and a history of the gold you received and spent (amount, reason and time); the cards you own and when you got them; your decks and which one is active; challenges you accepted, your progress and claimed rewards; the card backs you own, the one you selected and your progress towards unlocking others; your previous usernames and when they were changed; when your profile was last updated | Created by the game as you play |
| **Match data** | During a match: the game state (cards in hand, on the board and in your deck, your actions). After a match between two players: a match record with both players' account IDs, the winner, the date and time, the duration and the decks both players used | Created by the game server |
| **Chat messages** | Messages you type in a match chat (up to 200 characters) | You. Passed on to your opponent in real time and **not stored** (see section 8) |
| **Online status** | Whether you are online, searching for a match or in a match | Created by the game server while you are connected |
| **Technical data** | Your IP address, browser and device type, and the time of requests and connections; the game server's own logs, which contain your username, account ID, connection times, game actions and error messages, and in some connection errors the technical details of the request including your IP address and browser type | Your browser, automatically, when it loads the website and connects to the game server |
| **Login session** | A login token stored in your browser so you stay logged in | Created by our login provider when you log in |
| **Messages to us** | Your e-mail address and whatever you write to us | You, if you e-mail us |

We do **not** collect your real name, postal address, phone number, date of birth, payment details, precise location, contacts or advertising identifiers, and we do not use analytics or tracking tools.

## 3. Why we use your data and on what legal basis

| Purpose | Data used | Legal basis (GDPR) |
|---|---|---|
| Creating your account, logging you in, keeping you logged in and letting you reset a forgotten password | Account, login session | Performing our contract with you (the Terms of Service) — Art. 6(1)(b) |
| Providing the game: matches against other players and against the computer, matchmaking, your collection, decks, card packs, gold, challenges, rewards, card backs and profile | Account, profile and progress, match data, online status | Contract — Art. 6(1)(b) |
| Showing your username, hero and card back to your opponent and passing on your chat messages | Username, profile, chat messages | Contract — Art. 6(1)(b) |
| Ranked play: rank points, the public leaderboard, the online players list and your match history | Username, profile and progress, match records, online status | Contract — Art. 6(1)(b). These are core features of a competitive online game and are described in the Terms of Service. |
| Keeping the game secure, working and fair: finding and fixing bugs, investigating cheating, abuse and attacks, enforcing the Terms of Service | Technical data, server logs, account, match data | Our legitimate interest in running a secure and fair game — Art. 6(1)(f) |
| Being able to show that you accepted the Terms of Service and confirmed your age | Record of acceptance | Our legitimate interest in proving the terms of our agreement — Art. 6(1)(f) |
| Answering your messages and handling requests about your data | Messages to us, account | Our legal obligation to answer data-protection requests — Art. 6(1)(c); our legitimate interest in answering other messages — Art. 6(1)(f) |
| Establishing or defending legal claims, if that is ever necessary | The data relevant to the claim | Legitimate interest — Art. 6(1)(f) |

We do not rely on your consent for any of this, and we do not use your data for advertising or profiling. Matchmaking and rank points are calculated automatically, but they have no legal or similarly significant effect on you.

You are not legally obliged to give us any data. However, without an e-mail address, a password and a username we cannot create an account, and without an account you cannot play.

## 4. What other players and the public can see

- **Public profile.** Your username, rank points, numbers of games, wins, losses and draws, chosen hero, selected card back, account ID, account creation date and the time your profile was last updated are public. Players can see them in the game (for example on the leaderboard), and they can also be read through the game's public database interface without logging in.
- **Online players list.** While you are connected, all logged-in players see your username, rank points and whether you are online, searching for a match or in a match.
- **During a match**, your opponent sees your username, hero, card back, the cards you play, your chat messages and the match log, which names you.
- **Match records.** Both players in a match between two people can see its record: the date, the opponent's username, the result, the duration and the decks both players used.
- **Chat.** Your opponent can of course read, remember or screenshot what you write. Please do not share personal information in chat.

## 5. Who else receives your data

We use a few service providers (processors) that process data only on our behalf and under data processing terms:

| Provider | What it does for us | Data involved | Where |
|---|---|---|---|
| **Supabase** | Login service and database: stores your account, profile, progress, decks and match records, and sends the e-mails of the login service (for example a password-reset link when you ask for one) | Account, record of acceptance, profile and progress, match records, login session, and technical data (IP address, browser type) when your browser or the game server connects to it | Database hosted in [TO CONFIRM: Supabase project region, e.g. EU (Frankfurt)] |
| **Render** | Runs the game server (matches, matchmaking, chat relay, rewards) | Account ID, username, login token (checked, not stored), match data, chat messages in transit, online status, technical data, server logs | [TO CONFIRM: Render service region] |
| **Vercel** | Hosts and delivers the website files | Technical data (IP address, browser type) | Global content delivery network |
| **Google (Gmail)** | Our e-mail service, only if you e-mail us or we e-mail you | Your e-mail address and the content of the messages | Google's data centres |

Other recipients:

- **Other players** see the data described in section 4.
- **Authorities** (for example the police or a court) may receive data if the law requires us to provide it.

We do not sell your data, and we do not share it with advertisers or data brokers.

## 6. Transfers outside the EU

Supabase, Render, Vercel and Google are companies based in the United States or belonging to US groups [TO CONFIRM: Supabase's contracting entity as named in its Data Processing Addendum]. Even where data is stored in the EU, these companies or their support staff may be able to access it from outside the European Economic Area. Such transfers are protected by [TO CONFIRM: for each provider, the EU Standard Contractual Clauses in its Data Processing Addendum, or its certification under the EU-U.S. Data Privacy Framework]. You can ask us for more information about these safeguards at magicsoldier2@gmail.com.

## 7. Data stored in your browser

Mysteria **does not use cookies**. It uses your browser's local storage (and, for two entries, session storage) only for things the game needs to work:

| Name | What it stores | How long |
|---|---|---|
| `sb-…-auth-token` | Your login session (login token and basic account details such as your e-mail address and username) so you stay logged in | Until you log out |
| `tutorial_completed_<your account ID>` | That you have finished or closed the tutorial, so it is not shown again | Until you clear your browser data |
| `mysteria.settings.v1` | Your game settings: sound volumes and mute, graphics quality, reduced motion, colour-blind palette, animation speed and whether the combat log is shown | Until you clear your browser data |
| `mysteria.v2` | That you have switched to the new version of the game while both versions are available | Until you clear your browser data |
| `mysteria:preload-reload:<file name>` (session storage) | That the page was reloaded once because a game file failed to load after an update, so it is not reloaded again and again | Until you close the browser tab |
| `mysteria.packs.v1` (session storage) | The card pack you are opening, if the page is reloaded before you have seen all of it: the cards you got (and how many copies you now own), the pack's name and price, your new gold balance, a card back you got, which cards you have already turned over, and your account ID so the entry is only ever shown to the account that bought the pack | Until you have seen the summary, at the latest until you close the browser tab |

Your browser may also cache the game's files (images, 3D models, sounds and music) so that the game loads faster. These files contain no information about you.

Because this storage is strictly necessary to provide the game you asked for, the law does not require your consent for it. There are no advertising, analytics or tracking technologies in Mysteria. The game loads its files only from our own hosting and talks only to our game server and our login and database provider. Fonts are served from our own hosting, not from a third-party font service.

The "Community" button opens our Discord server in a new tab. Discord is a separate service: nothing is sent to Discord unless you click the button, and Discord's own privacy policy applies when you use it.

## 8. How long we keep your data

| Data | How long |
|---|---|
| Account, record of acceptance, profile and progress | As long as your account exists. If you do not log in or play for **3 years**, we delete the account. Before we do, we will try to warn you by e-mail at least 30 days in advance. |
| Match records | As long as both players' accounts exist. When either player's account is deleted, the records of their matches are deleted too. |
| Game state of a match in progress | Only in the game server's memory, during the match. It is discarded about 5 seconds after the match ends (or after 30 seconds if a player disconnects and does not come back). |
| Chat messages | **Not stored.** The server passes them on and forgets them. They stay visible in your and your opponent's browser until the match screen is closed or the page is reloaded. |
| Online status | Only while you are connected |
| Game server logs (Render) | [TO CONFIRM: 7 days on Render's Hobby plan; 14 or 30 days on paid plans], then deleted automatically |
| Database and access logs (Supabase) | [TO CONFIRM: 1 day on Supabase's Free plan; 7 days on the Pro plan], then deleted automatically |
| Security log of the login service (sign-ins, sign-ups, logouts, with IP address) | 90 days |
| Database backups | [TO CONFIRM: none on Supabase's Free plan; on the Pro plan, daily backups kept for 7 days] |
| E-mails with us | As long as needed to deal with your message. Records of requests about your data rights are kept for up to 3 years after we answer them, so that we can show how we handled them. |

Vercel and Render also keep their own short-term security and request logs under their data processing terms.

## 9. Games against the computer

Opponents marked "(AI)" are computer programs that run entirely on our game server. When you chat with an AI opponent, the server only checks your message for keywords (for example "gg" or "hello") to pick a ready-made reply. Your message is not stored and is **not sent to any external AI service**. Winning against the AI earns gold, and these matches count towards some challenges, but they are not recorded in your match history and do not change your rank or your win/loss statistics. The game server keeps an internal record of each of these matches (when it was played, the result and the opponent's difficulty), which is used to give rewards, to count progress towards challenges and card backs, and to prevent abuse. Other players cannot see it, and it is deleted together with your account.

## 10. Your rights

Under the GDPR you have the right to:

- **Access** your data and get a copy of it (Art. 15);
- have inaccurate data **corrected** (Art. 16), for example your e-mail address or a username that you can no longer change yourself;
- have your data **deleted** (Art. 17), which means deleting your account;
- **restrict** how we use your data in certain cases (Art. 18);
- receive the data you gave us and your game data in a machine-readable format and have it **transferred** to someone else (Art. 20);
- **object** to processing based on our legitimate interests (Art. 21). We will stop unless we have compelling reasons to continue, for example to investigate cheating or an attack.

**How to exercise them.** E-mail **magicsoldier2@gmail.com** from the e-mail address of your Mysteria account and include your username. If you write from another address, we may ask you to confirm that the account is yours before we act. It is free. We answer within one month. If a request is complex, we may need up to two more months, and in that case we will tell you within the first month.

**Deleting your account.** There is no delete button in the game yet, so please ask by e-mail. We delete the account within one month of your request. Deletion removes your login, profile, gold, cards, decks, challenges, card backs, record of acceptance and match records. Removing your match records also removes those matches from your former opponents' match history (their totals and rank stay as they are). Copies in logs and backups disappear when those expire (section 8). Deletion is permanent: your cards, gold and progress cannot be restored.

**Complaints.** If you think we handle your data unlawfully, please tell us first so that we can fix it. You also have the right to lodge a complaint with a data protection supervisory authority, in particular in the EU country where you live or work or where the problem happened. In the Czech Republic this is the Office for Personal Data Protection (Úřad pro ochranu osobních údajů), Pplk. Sochora 27, 170 00 Praha 7, https://uoou.gov.cz.

## 11. Children

You must be **at least 15 years old** to create an account. We do not knowingly process data of children under 15. If we learn that an account belongs to someone under 15, we will delete it. If you are a parent or guardian and believe your child has an account, please contact us.

## 12. Security

- All connections between your browser, the website, the game server and the database are encrypted (HTTPS).
- Passwords are handled only by our login provider and stored as hashes, never in readable form.
- The game server checks your login token every time you connect, and game rules are enforced on the server, not in your browser.
- Database access rules limit which data a logged-in player can read or change. The keys that give full database access are kept only on the game server and are never sent to players.
- Only the operator has administrative access to the hosting and database accounts.

No online service can be completely secure. If a security incident puts your data at risk, we will inform the supervisory authority and, where the law requires it, you.

## 13. Changes to this policy

We will update this policy when the game or the way we handle data changes. The version and effective date are shown at the top. If a change matters to you, we will tell you in the game before it takes effect. Earlier versions are available on request.

## 14. Contact

Antonín Fiala · **magicsoldier2@gmail.com**
