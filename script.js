const fileInput = document.getElementById("fileInput");
const viewer = document.getElementById("viewer");
const toggleThemeBtn = document.getElementById("toggleTheme");
const decreaseFontBtn = document.getElementById("decreaseFont");
const increaseFontBtn = document.getElementById("increaseFont");
const progressContainer = document.getElementById("progressContainer");
const progressBar = document.getElementById("progressBar");
const header = document.querySelector("header");

let darkMode = true;
let fontSize = 1.1;
let lastScrollTop = 0;

// === Theme toggle ===
toggleThemeBtn.addEventListener("click", () => {
  darkMode = !darkMode;
  if (darkMode) {
    document.body.classList.remove("light");
    viewer.classList.remove("light");
    header.classList.remove("light");
  } else {
    document.body.classList.add("light");
    viewer.classList.add("light");
    header.classList.add("light");
  }
});

// === Font size controls ===
decreaseFontBtn.addEventListener("click", () => {
  fontSize = Math.max(0.8, fontSize - 0.1);
  viewer.style.fontSize = fontSize + "rem";
});

increaseFontBtn.addEventListener("click", () => {
  fontSize = Math.min(2, fontSize + 0.1);
  viewer.style.fontSize = fontSize + "rem";
});

// === Header hide on scroll down, show on scroll up ===
window.addEventListener("scroll", () => {
  let st = window.scrollY;
  if (st > lastScrollTop) {
    header.style.transform = "translateY(-100%)"; // hide
  } else {
    header.style.transform = "translateY(0)"; // show
  }
  lastScrollTop = st <= 0 ? 0 : st;
});

// === Normalize paths inside EPUB ===
function normalizePath(path) {
  const parts = [];
  path.split("/").forEach((part) => {
    if (part === "..") {
      parts.pop();
    } else if (part !== ".") {
      parts.push(part);
    }
  });
  return parts.join("/");
}

// === EPUB Loader ===
fileInput.addEventListener("change", async (evt) => {
  const file = evt.target.files[0];
  if (!file) return;
  viewer.innerHTML = "";
  progressContainer.style.display = "block";
  progressBar.style.width = "0%";

  const arrayBuffer = await file.arrayBuffer();
  const zip = await JSZip.loadAsync(arrayBuffer);

  // Step 1: Find container.xml
  const containerXml = await zip.file("META-INF/container.xml").async("string");
  const parser = new DOMParser();
  const containerDoc = parser.parseFromString(containerXml, "application/xml");
  const opfPath = containerDoc
    .querySelector("rootfile")
    .getAttribute("full-path");

  // Step 2: Parse content.opf
  const opfXml = await zip.file(opfPath).async("string");
  const opfDoc = parser.parseFromString(opfXml, "application/xml");

  const manifest = {};
  opfDoc.querySelectorAll("manifest item").forEach((item) => {
    manifest[item.getAttribute("id")] = item.getAttribute("href");
  });

  const spine = Array.from(opfDoc.querySelectorAll("spine itemref")).map(
    (ref) => manifest[ref.getAttribute("idref")]
  );

  const basePath = opfPath.substring(0, opfPath.lastIndexOf("/") + 1);

  // --- Cover detection ---
  const coverMeta = opfDoc.querySelector("metadata meta[name='cover']");
  if (coverMeta) {
    const coverId = coverMeta.getAttribute("content");
    const coverHref = manifest[coverId];
    if (coverHref) {
      const coverPath = basePath + coverHref;
      if (zip.file(coverPath)) {
        const blob = await zip.file(coverPath).async("blob");
        const url = URL.createObjectURL(blob);
        const img = document.createElement("img");
        img.src = url;
        viewer.appendChild(img);
      }
    }
  }

  // Step 3: Load chapters sequentially
  for (let i = 0; i < spine.length; i++) {
    const href = basePath + spine[i];
    if (!zip.file(href)) continue;

    const chapter = await zip.file(href).async("string");
    const chapterDoc = parser.parseFromString(chapter, "text/html");

    // Extract styles
    chapterDoc.querySelectorAll("style").forEach((style) => {
      const s = document.createElement("style");
      s.innerHTML = style.innerHTML;
      viewer.appendChild(s);
    });

    // Extract body content
    const body = chapterDoc.body || chapterDoc.querySelector("body");
    if (body) {
      const div = document.createElement("div");
      div.innerHTML = body.innerHTML;

      // Fix image paths
      const imgs = div.querySelectorAll("img");
      for (let img of imgs) {
        let src = img.getAttribute("src");
        if (!src) continue;

        let imgPath;
        if (src.startsWith("http") || src.startsWith("data:")) {
          continue; // external
        } else if (src.startsWith("/")) {
          imgPath = src.replace(/^\//, "");
        } else {
          imgPath = href.substring(0, href.lastIndexOf("/") + 1) + src;
        }

        imgPath = normalizePath(imgPath);

        let file = zip.file(imgPath);

        // fallback: check manifest
        if (!file) {
          const alt = Object.values(manifest).find((h) => h.endsWith(src));
          if (alt) {
            file = zip.file(basePath + alt);
          }
        }

        if (file) {
          try {
            const blob = await file.async("blob");
            const url = URL.createObjectURL(blob);
            img.setAttribute("src", url);
          } catch (e) {
            img.setAttribute("src", "");
          }
        } else {
          img.setAttribute("src", "");
        }
      }

      viewer.appendChild(div);
    }

    // Update progress
    progressBar.style.width = ((i + 1) / spine.length) * 100 + "%";
  }

  progressContainer.style.display = "none";
});
