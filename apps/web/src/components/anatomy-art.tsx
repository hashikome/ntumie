// The landing's "How to read a collection": a sample collection with its four parts labelled, drawn
// as one picture on wider screens and as a numbered card with its key on a phone (prototype
// public.js, pub-anat). It is an illustration, so its words are its own, not read from a collection.
const label =
  "Annotated collection: 1 the idea, its title and description; 2 sections that put resources in order; 3 a resource with its source; 4 one address that keeps improving";

export function AnatomyArt() {
  return (
    <>
      <svg className="anat-svg" viewBox="0 0 1200 430" role="img" aria-label={label}>
        <rect className="pg" x="330" y="0" width="540" height="430" rx="20" />
        <text className="h" x="370" y="58" fontSize="30">
          Starting a kitchen garden
        </text>
        <text className="m" x="370" y="90" fontSize="15">
          What to grow, where, and how to keep it growing,
        </text>
        <text className="m" x="370" y="110" fontSize="15">
          in the order a first season needs.
        </text>
        <text className="h" x="370" y="160" fontSize="20">
          Choosing a spot
        </text>
        <text x="370" y="192" fontSize="16" fontWeight="700">
          Positioning vegetables
        </text>
        <text className="m" x="370" y="212" fontSize="13">
          rhs.org.uk · guide
        </text>
        <text x="370" y="244" fontSize="16" fontWeight="700">
          Soil Texture Analysis "The Jar Test"
        </text>
        <text className="m" x="370" y="264" fontSize="13">
          hgic.clemson.edu · how-to
        </text>
        <text className="h" x="370" y="314" fontSize="20">
          Preparing beds
        </text>
        <text x="370" y="346" fontSize="16" fontWeight="700">
          Composting
        </text>
        <text className="m" x="370" y="366" fontSize="13">
          rhs.org.uk · guide
        </text>
        <text className="m" x="370" y="408" fontSize="13">
          ntumie.link/c/01a2…
        </text>
        <circle className="dot" cx="350" cy="52" r="6" />
        <path className="ln" d="M344 52 H270" />
        <text className="k" x="20" y="46" fontSize="17">
          1 The idea
        </text>
        <text x="20" y="70" fontSize="15">
          A title and one sentence
        </text>
        <text x="20" y="90" fontSize="15">
          on what it explains.
        </text>
        <circle className="dot" cx="350" cy="155" r="6" />
        <path className="ln" d="M344 155 C300 155 300 205 270 205" />
        <text className="k" x="20" y="200" fontSize="17">
          2 Sections
        </text>
        <text x="20" y="224" fontSize="15">
          Put resources in the order
        </text>
        <text x="20" y="244" fontSize="15">
          they make sense.
        </text>
        <circle className="dot" cx="850" cy="200" r="6" />
        <path className="ln" d="M856 200 H930" />
        <text className="k" x="944" y="194" fontSize="17">
          3 A resource
        </text>
        <text x="944" y="218" fontSize="15">
          Its title, where it lives
        </text>
        <text x="944" y="238" fontSize="15">
          and why it is here.
        </text>
        <circle className="dot" cx="850" cy="404" r="6" />
        <path className="ln" d="M856 404 C890 404 890 356 930 356" />
        <text className="k" x="944" y="350" fontSize="17">
          4 One address
        </text>
        <text x="944" y="374" fontSize="15">
          Share it once; it keeps
        </text>
        <text x="944" y="394" fontSize="15">
          improving.
        </text>
      </svg>
      <div className="anat-m">
        <div className="anat-card">
          <div className="anat-row">
            <span className="anat-n" aria-hidden="true">
              1
            </span>
            <div>
              <p className="t1">Starting a kitchen garden</p>
              <p className="m">
                What to grow, where, and how to keep it growing, in the order a first season needs.
              </p>
            </div>
          </div>
          <div className="anat-row">
            <span className="anat-n" aria-hidden="true">
              2
            </span>
            <div>
              <p className="t2">Choosing a spot</p>
            </div>
          </div>
          <div className="anat-row">
            <span className="anat-n" aria-hidden="true">
              3
            </span>
            <div>
              <p className="t3">Positioning vegetables</p>
              <p className="m">rhs.org.uk · guide</p>
            </div>
          </div>
          <div className="anat-row">
            <span />
            <div>
              <p className="t3">Soil Texture Analysis "The Jar Test"</p>
              <p className="m">hgic.clemson.edu · how-to</p>
            </div>
          </div>
          <div className="anat-row">
            <span className="anat-n" aria-hidden="true">
              4
            </span>
            <div>
              <p className="m">ntumie.link/c/01a2…</p>
            </div>
          </div>
        </div>
        <ol className="anat-key">
          <li>
            <b>The idea</b>A title and one sentence on what it explains.
          </li>
          <li>
            <b>Sections</b>Put resources in the order they make sense.
          </li>
          <li>
            <b>A resource</b>Its title, where it lives and why it is here.
          </li>
          <li>
            <b>One address</b>Share it once; it keeps improving.
          </li>
        </ol>
      </div>
    </>
  );
}
