// Ntumie's Privacy notice and Terms of service (the locked prototype's legal.js), drafts until the owner's
// review: a lawyer checks them under Tanzanian law, and what is marked "to confirm" needs a decision.
import type { ReactNode } from "react";

/** A part that needs a decision before launch. */
export function ToConfirm({ children }: { children: ReactNode }) {
  return <span className="lg-tbc">{children}</span>;
}

function Mail({ email }: { email: string }) {
  return <a href={`mailto:${email}`}>{email}</a>;
}

export const privacyTitle = "Privacy notice";

export function PrivacyBody({ email }: { email: string }) {
  return (
    <>
      <section>
        <h2>1. Who we are and what this notice covers</h2>
        <p>
          Ntumie is a service of Shikome Technology Limited, Dar es Salaam, Tanzania (
          <ToConfirm>company registration number and registered address to confirm</ToConfirm>). We
          decide how the personal data in Ntumie is used, so we are its data controller under
          Tanzania's Personal Data Protection Act, 2022 (
          <ToConfirm>
            registration with the Personal Data Protection Commission to confirm
          </ToConfirm>
          ).
        </p>
        <p>
          This notice covers the Ntumie website and your Ntumie account: signing in, your hub and
          collections, saves and subscriptions, comments, notifications, imports and exports, and
          messages to Support. It does not cover the sites that saved links point to; they have
          their own notices. It explains how we handle personal data and does not replace the Terms
          of service. <ToConfirm>which document prevails if the two conflict to confirm</ToConfirm>.
        </p>
        <p>
          Write to us about privacy at <Mail email={email} /> (
          <ToConfirm>Data Protection Officer contact to confirm</ToConfirm>).
        </p>
      </section>
      <section>
        <h2>2. What we collect and where it comes from</h2>
        <ul>
          <li>
            <b>Your account, from you:</b> your email address, name and username, your timezone, and
            how you sign in (passkeys, a password kept only as a scrambled hash, and an
            authenticator app). Your email address is never public. If you invite someone to a
            collection by email, their address is seen only by the collection's owner, in its access
            list.
          </li>
          <li>
            <b>Your picture, from Gravatar:</b> we look up the Gravatar for your sign-in email.
            Without one, Ntumie draws a portrait for you.
          </li>
          <li>
            <b>Your hub and collections, from you:</b> the hub's name, handle, picture and
            description; the links you save, with their notes, sections and tags; the comments you
            post on collections.
          </li>
          <li>
            <b>Saves and subscriptions, from you:</b> the collections you save and the hubs you
            subscribe to. Saves are private: no one else sees who saved what. A hub's owner and
            managers see who subscribes to it, so they can remove or block a subscriber.
          </li>
          <li>
            <b>Counts of reading, from how Ntumie is used:</b> how often collections are viewed and
            from where (Discover, search, the hub's page, a shared link or elsewhere, never the
            address you came from), which links are opened, and saves and subscribers. A hub's owner
            and managers see counts only, never who, and a count of saves under 5 reads “fewer than
            5”.
          </li>
          <li>
            <b>Sign-ins and security, from your device:</b> when you sign in, your IP address,
            device and browser, and an approximate place, kept in your Audit log so you can spot
            what wasn't you.
          </li>
          <li>
            <b>Imports and exports, from you:</b> the files you import and the exports you ask for.
          </li>
          <li>
            <b>Messages to us, from you:</b> what you write to Support.
          </li>
        </ul>
      </section>
      <section>
        <h2>3. Why we use it, and on what basis</h2>
        <ul>
          <li>
            <b>To provide Ntumie:</b> to sign you in, show your collections to the people you chose,
            and count reading for owners (<ToConfirm>legal basis to confirm</ToConfirm>).
          </li>
          <li>
            <b>To keep Ntumie and your account safe:</b> to secure sign-ins, keep your Audit log,
            and let the Ntumie team hold a collection or suspend an account that breaks the Terms,
            always with a reason that you are told (<ToConfirm>legal basis to confirm</ToConfirm>).
          </li>
          <li>
            <b>To improve Ntumie:</b> with product analytics in PostHog (
            <ToConfirm>legal basis and whether analytics needs your consent to confirm</ToConfirm>).
          </li>
          <li>
            <b>To write to you:</b> email carries sign-in codes, invitations and the export links
            you ask for; never marketing (<ToConfirm>legal basis to confirm</ToConfirm>).
          </li>
          <li>
            <b>To meet the law:</b> where Tanzanian law requires us to keep or disclose data.
          </li>
        </ul>
      </section>
      <section>
        <h2>4. Who we share it with</h2>
        <p>
          We don't sell personal data. People see what your sharing settings allow: a public
          collection, its hub and your name on it are visible to anyone, and a shared collection to
          the people you share it with. The Ntumie team never sees private collections. We use
          service providers who act on our instructions:
        </p>
        <ul>
          <li>
            Our hosting provider, <ToConfirm>name, location and what it holds to confirm</ToConfirm>
            .
          </li>
          <li>
            Our email delivery provider, <ToConfirm>name and location to confirm</ToConfirm>.
          </li>
          <li>
            PostHog, for product analytics, <ToConfirm>what it receives to confirm</ToConfirm>.
          </li>
          <li>
            Gravatar, which receives a coded form of your email address when we look up your picture
            (<ToConfirm>what it receives to confirm</ToConfirm>).
          </li>
        </ul>
        <p>We disclose personal data to authorities only when Tanzanian law requires it.</p>
      </section>
      <section>
        <h2>5. Data that leaves Tanzania</h2>
        <p>
          PostHog processes analytics in the United States. Gravatar is a service outside Tanzania.{" "}
          <ToConfirm>where our hosting and email providers store data to confirm</ToConfirm>.{" "}
          <ToConfirm>
            the safeguards for each transfer under the Personal Data Protection Act to confirm
          </ToConfirm>
          .
        </p>
      </section>
      <section>
        <h2>6. How long we keep it</h2>
        <ul>
          <li>
            <b>Your account and collections:</b> while your account is open. A deactivated account
            is kept, hidden from everyone, until you reactivate or delete it.
          </li>
          <li>
            <b>When you delete your account:</b> you have 30 days to change your mind. Then your
            hubs and the collections you own are removed, and so are your comments; the links and
            sections you added to others' collections stay without your name, and your hubs' handles
            stay reserved, never reused.
          </li>
          <li>
            <b>When you delete a hub:</b> it's out of sight for 30 days, and its owner can restore
            it until then. Then it and its collections are removed, and its handle stays reserved,
            never reused. A hidden hub is kept until its owner shows it again or deletes it.
          </li>
          <li>
            <b>Your Audit log:</b> your events for a year; the team's actions on your account or
            collections for two years. Entries are never edited.
          </li>
          <li>
            <b>Imports:</b> the file itself isn't kept; the links read from it are kept until 30
            days after you last changed the import.
          </li>
          <li>
            <b>Exports:</b> a small export downloads at once and is not kept. A large one is
            prepared, emailed to you as a link that works for 7 days, and then deleted. A copy from
            Download your data is kept the same way: 7 days, then deleted.
          </li>
          <li>
            <b>Counts of reading:</b> daily totals for 180 days.
          </li>
          <li>
            <b>Notifications:</b> 90 days.
          </li>
          <li>
            <b>Messages to Support:</b> <ToConfirm>period to confirm</ToConfirm>.
          </li>
          <li>
            <b>Backups:</b> <ToConfirm>how long backups keep deleted data to confirm</ToConfirm>.
          </li>
        </ul>
      </section>
      <section>
        <h2>7. Your rights and how to ask</h2>
        <p>
          You can see and correct your account in Settings and download your data there. You
          deactivate or delete your account in your account settings, which "Deactivate or delete
          your account" in Settings opens. You can also ask us what we hold about you, ask us to
          correct or delete it, or object to a use, by writing to <Mail email={email} />. We check
          that a request comes from you, usually by a code to your sign-in email, and answer{" "}
          <ToConfirm>within 30 days to confirm</ToConfirm>.
        </p>
        <p>
          If you are not satisfied with our answer, you can complain to the Personal Data Protection
          Commission of Tanzania.
        </p>
      </section>
      <section>
        <h2>8. Cookies and storage on your device</h2>
        <p>
          One cookie keeps you signed in (<ToConfirm>how long it lasts to confirm</ToConfirm>). Your
          choices on a device, such as appearance and how links open, stay in that browser only.
          Analytics{" "}
          <ToConfirm>
            which cookies PostHog sets, how long they last, and the choice you have to confirm
          </ToConfirm>
          .
        </p>
      </section>
      <section>
        <h2>9. How we protect it</h2>
        <p>
          You sign in with a passkey, or with a password and, if you turn it on, an authenticator
          app. We email you only to confirm your address and to reset or change your password.
          Changes to your sign-in methods ask you to confirm it's you first. The Ntumie team never
          sees private collections. It works through one admin, with managers and moderators, and
          every action it takes is recorded with its reason. No service can promise perfect
          security, but we work to keep your data safe. If a breach puts your data at risk, we tell
          the Commission and you as the law requires (
          <ToConfirm>breach notification timing, noted as within 72 hours, to confirm</ToConfirm>).
        </p>
      </section>
      <section>
        <h2>10. Children and automated decisions</h2>
        <p>
          Ntumie is not meant for children under <ToConfirm>age to confirm</ToConfirm>. We do not
          build profiles to make decisions about you, and holds and suspensions are decided by
          people on the Ntumie team (
          <ToConfirm>that no automated decision-making or profiling applies to confirm</ToConfirm>).
        </p>
      </section>
      <section>
        <h2>11. Changes to this notice</h2>
        <p>
          The date at the top says when this notice took effect. When we change it in a way that
          matters, we tell account holders <ToConfirm>how and how far ahead to confirm</ToConfirm>.
        </p>
      </section>
    </>
  );
}

export const termsTitle = "Terms of service";

export function TermsBody({ email }: { email: string }) {
  return (
    <>
      <section>
        <h2>1. Who we are and accepting these terms</h2>
        <p>
          Ntumie is a service of Shikome Technology Limited, Dar es Salaam, Tanzania (
          <ToConfirm>company registration number and registered address to confirm</ToConfirm>).
          These terms are the agreement between you and us when you use Ntumie. You accept them when
          you create an account, by continuing past the note that links to them (
          <ToConfirm>how acceptance and the accepted version are recorded to confirm</ToConfirm>).
          You can read public collections without an account.
        </p>
        <p>
          The Privacy notice explains how we handle personal data and sits beside these terms.{" "}
          <ToConfirm>which document prevails if the two conflict to confirm</ToConfirm>. No separate
          agreement applies unless we sign one with you.
        </p>
      </section>
      <section>
        <h2>2. What Ntumie is and who can use it</h2>
        <p>
          Ntumie lets you gather links around one idea, put them in order with sections, notes and
          tags, and share the collection with one address. You can read, save and subscribe to other
          people's public collections and hubs, and comment on collections where you're allowed to.
        </p>
        <p>
          You must be at least <ToConfirm>age to confirm</ToConfirm> to have an account. Ntumie is
          offered <ToConfirm>territories to confirm</ToConfirm>. An account can run more than one
          hub, and a hub can have managers and editors besides its owner. Ntumie stores links, not
          the pages they point to: we show a page's title and site, and we don't host files or
          media.
        </p>
      </section>
      <section>
        <h2>3. Your account and how to use Ntumie</h2>
        <p>
          Keep your sign-in methods to yourself and your email address current; you're responsible
          for what happens in your account. Tell us at <Mail email={email} /> if you think someone
          else got in.
        </p>
        <p>
          Not allowed: spam and misleading links, malware, collections copied from others and passed
          off as your own, impersonation, harassment, getting around a hold or suspension, and
          anything unlawful in Tanzania. Section 8 says what the Ntumie team may do about it.
        </p>
      </section>
      <section>
        <h2>4. Your content and ours</h2>
        <p>
          Your collections, notes and comments stay yours. You let us store them and show them to
          the people your settings allow, for as long as they're on Ntumie. A public collection is
          listed on your hub and on Discover, and anyone can read and save it; one shared as Anyone
          with the link can be read by anyone who has the link; one set to Only people with access
          is seen only by the people you add. Comments you post stay with the collection; if you
          delete your account, they're deleted with it (one others answered reads "[deleted]", so
          their replies still make sense).
        </p>
        <p>
          You're responsible for what you post and for having the right to post it. Saved links must
          be public web addresses, and the sites they point to belong to others. Ntumie itself, its
          name and its design are ours.{" "}
          <ToConfirm>what we may do with feedback you send to confirm</ToConfirm>.
        </p>
      </section>
      <section>
        <h2>5. Plans and payment</h2>
        <p>
          Ntumie is free to use. Public collections and sharing by link are free. Only people with
          access is a premium feature: on the free plan, a collection already set to it can still be
          read by the people added, but not changed until it's made public or link-only.{" "}
          <ToConfirm>
            paid plans: prices, currency, taxes, billing, renewals, refunds and cancellation to
            confirm
          </ToConfirm>
          .
        </p>
      </section>
      <section>
        <h2>6. Your privacy</h2>
        <p>
          The Privacy notice says what personal data we collect, why, who we share it with, how long
          we keep it, and your rights.{" "}
          <ToConfirm>
            whether a data processing agreement is offered to any customer to confirm
          </ToConfirm>
          .
        </p>
      </section>
      <section>
        <h2>7. Support, availability and changes to Ntumie</h2>
        <p>
          Support is by email at <Mail email={email} />. We work to keep Ntumie running, but we
          don't promise it will always be available: it relies on hosting, email and other
          providers, and on maintenance (
          <ToConfirm>service commitments and maintenance notice to confirm</ToConfirm>). We may
          change or retire features; when a change takes away something you use, we tell you{" "}
          <ToConfirm>how far ahead to confirm</ToConfirm>.
        </p>
      </section>
      <section>
        <h2>8. Holds, suspension and ending</h2>
        <p>
          The Ntumie team may hold a collection, which hides it from everyone but you so you can
          correct it, or suspend an account, which stops it signing in and hides its content. Each
          time, you are told the reason. If you think we got it wrong, write to{" "}
          <Mail email={email} />. We may end an account for serious or repeated breaches of these
          terms, after telling you why (
          <ToConfirm>the notice period and process for ending an account to confirm</ToConfirm>).
        </p>
        <p>
          You can deactivate your account at any time and reactivate it later, or delete it, with 30
          days to change your mind; both are in your account settings, which "Deactivate or delete
          your account" in Settings opens. When it's deleted, your hubs and the collections you own
          are removed, so are your comments, and the rest of what you added to others' collections
          stays without your name. A hub's owner can also hide the hub, or delete it, with 30 days
          to restore it. Download your data first from Settings if you want a copy. The Privacy
          notice says what we keep afterwards and for how long.
        </p>
      </section>
      <section>
        <h2>9. Warranties and liability</h2>
        <p>
          The links in collections point to sites we don't run, and we don't answer for their
          content. Ntumie is provided as it is.{" "}
          <ToConfirm>
            warranties and limits of liability, reviewed under Tanzanian law for each type of user,
            to confirm
          </ToConfirm>
          . Nothing in these terms takes away rights the law gives you.
        </p>
      </section>
      <section>
        <h2>10. Complaints and disputes</h2>
        <p>
          If something goes wrong, write to <Mail email={email} /> and we will try to put it right.{" "}
          <ToConfirm>escalation steps and response times to confirm</ToConfirm>. These terms are
          governed by the laws of Tanzania.{" "}
          <ToConfirm>courts or dispute process to confirm</ToConfirm>.
        </p>
      </section>
      <section>
        <h2>11. Changes to these terms</h2>
        <p>
          The date at the top says when these terms took effect. When we change them in a way that
          matters, we tell account holders before the change applies{" "}
          <ToConfirm>how, how far ahead, and whether you must accept again to confirm</ToConfirm>.
        </p>
      </section>
    </>
  );
}
