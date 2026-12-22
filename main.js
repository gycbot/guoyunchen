(function () {
  var header = document.querySelector(".site-header");
  var tocLinks = Array.prototype.slice.call(document.querySelectorAll(".toc a"));
  var sections = tocLinks
    .map(function (link) {
      return document.querySelector(link.getAttribute("href"));
    })
    .filter(Boolean);

  function headerOffset() {
    return (header ? header.getBoundingClientRect().height : 0) + 10;
  }

  var lockedId = null;
  var lockTimer = null;

  tocLinks.forEach(function (link) {
    link.addEventListener("click", function (event) {
      var target = document.querySelector(link.getAttribute("href"));
      if (!target) return;
      event.preventDefault();
      lockedId = target.id;
      setActive(target.id);
      var top = target.getBoundingClientRect().top + window.pageYOffset - headerOffset();
      window.scrollTo({ top: top, behavior: "smooth" });
      if (history.replaceState) {
        history.replaceState(null, "", link.getAttribute("href"));
      }
      window.clearTimeout(lockTimer);
      lockTimer = window.setTimeout(function () {
        lockedId = null;
        updateActiveFromScroll();
      }, 1200);
    });
  });

  function setActive(id) {
    tocLinks.forEach(function (link) {
      var active = link.getAttribute("href") === "#" + id;
      link.classList.toggle("is-active", active);
      if (active) {
        link.setAttribute("aria-current", "true");
        var toc = link.parentElement;
        if (toc && toc.scrollWidth > toc.clientWidth) {
          var left = link.offsetLeft - 16;
          toc.scrollTo({ left: left, behavior: "smooth" });
        }
      } else {
        link.removeAttribute("aria-current");
      }
    });
  }

  function updateActiveFromScroll() {
    if (!sections.length) return;
    if (lockedId) {
      setActive(lockedId);
      return;
    }
    var offset = headerOffset() + 36;
    var current = sections[0];
    sections.forEach(function (section) {
      if (section.getBoundingClientRect().top - offset <= 0) {
        current = section;
      }
    });
    var atBottom =
      window.innerHeight + window.pageYOffset >= document.documentElement.scrollHeight - 8;
    if (atBottom) {
      current = sections[sections.length - 1];
    }
    setActive(current.id);
  }

  window.addEventListener("scroll", updateActiveFromScroll, { passive: true });
  window.addEventListener("resize", updateActiveFromScroll);
  updateActiveFromScroll();

  window.addEventListener("beforeprint", function () {
    document.querySelectorAll("details").forEach(function (item) {
      item.open = true;
    });
  });
})();
