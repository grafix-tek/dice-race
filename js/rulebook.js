(() => {
  "use strict";

  // Reserved extension point for the three themed Dice Race rulebook editions.
  // Add edition data here later; the menu entry and digital-book UI will appear
  // automatically. Keep the underlying game rules identical in every edition.
  const EDITIONS = [];

  if (!EDITIONS.length) return;

  const menu = document.getElementById("appMenu");
  const divider = menu?.querySelector(".menu-divider");
  if (!menu || !divider) return;

  const menuButton = document.createElement("button");
  menuButton.type = "button";
  menuButton.className = "menu-item";
  menuButton.textContent = "Rules & Consent to Play";
  menu.insertBefore(menuButton, divider);

  const overlay = document.createElement("div");
  overlay.className = "rulebook-overlay";
  overlay.hidden = true;
  overlay.innerHTML = `
    <div class="rulebook-shell">
      <div class="rulebook-cover">
        <button class="button button-secondary rulebook-back" type="button">‹ Back to Game</button>
        <p class="eyebrow">DICE RACE</p>
        <h1>Rules & Consent to Play</h1>
        <p class="muted">Choose an edition to begin.</p>
        <div class="rulebook-editions"></div>
      </div>
      <article class="rulebook-page" hidden></article>
    </div>`;
  document.body.append(overlay);

  const editionGrid = overlay.querySelector(".rulebook-editions");
  const page = overlay.querySelector(".rulebook-page");

  function showEdition(edition) {
    page.replaceChildren();
    const back = document.createElement("button");
    back.type = "button";
    back.className = "button button-secondary";
    back.textContent = "‹ All Editions";
    back.addEventListener("click", () => { page.hidden = true; editionGrid.hidden = false; });
    const title = document.createElement("h2");
    title.textContent = edition.title;
    page.append(back);
    if (edition.coverImage) {
      const image = document.createElement("img");
      image.src = edition.coverImage;
      image.alt = edition.coverAlt || edition.title;
      image.className = "rulebook-cover-image";
      page.append(image);
    }
    page.append(title);
    if (edition.introduction) {
      const intro = document.createElement("p");
      intro.textContent = edition.introduction;
      page.append(intro);
    }
    for (const section of edition.sections || []) {
      const heading = document.createElement("h3");
      heading.textContent = section.heading;
      page.append(heading);
      for (const paragraph of section.paragraphs || []) {
        const p = document.createElement("p");
        p.textContent = paragraph;
        page.append(p);
      }
    }
    const credit = document.createElement("p");
    credit.className = "rulebook-credit";
    credit.textContent = edition.credit || "Dice Race was conceived and developed together by Chris & Amy.";
    page.append(credit);
    const consent = document.createElement("button");
    consent.type = "button";
    consent.className = "button button-primary button-large";
    consent.textContent = "I Agree, Let's Play";
    consent.addEventListener("click", () => { overlay.hidden = true; });
    page.append(consent);
    editionGrid.hidden = true;
    page.hidden = false;
    page.scrollIntoView({ block: "start" });
  }

  for (const edition of EDITIONS) {
    const card = document.createElement("button");
    card.type = "button";
    card.className = "rulebook-edition";
    const title = document.createElement("strong");
    title.textContent = edition.title;
    const description = document.createElement("p");
    description.textContent = edition.description || "Read the rules in this edition.";
    if (edition.coverImage) {
      const image = document.createElement("img");
      image.src = edition.coverImage;
      image.alt = edition.coverAlt || edition.title;
      image.className = "rulebook-card-image";
      card.append(image);
    }
    card.append(title, description);
    card.addEventListener("click", () => showEdition(edition));
    editionGrid.append(card);
  }

  menuButton.addEventListener("click", () => {
    menu.classList.remove("open");
    menu.setAttribute("aria-hidden", "true");
    menu.inert = true;
    document.getElementById("menuBackdrop").hidden = true;
    document.getElementById("menuButton").setAttribute("aria-expanded", "false");
    overlay.hidden = false;
    editionGrid.hidden = false;
    page.hidden = true;
  });
  overlay.querySelector(".rulebook-back").addEventListener("click", () => { overlay.hidden = true; });
})();
