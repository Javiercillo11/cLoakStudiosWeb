// El proceso: al llegar, los pasos se van entintando uno tras otro y se quedan todos en negro.
const section = document.querySelector<HTMLElement>('#proceso');
const steps = [...document.querySelectorAll<HTMLElement>('[data-step]')];
const EVERY = 550; // ms entre pasos

if (section && steps.length && document.documentElement.classList.contains('motion')) {
  let timer = 0;
  let playing = false;
  const reset = () => steps.forEach((s) => s.classList.add('is-off'));
  reset();
  new IntersectionObserver(
    ([e]) => {
      if (e.intersectionRatio > 0.8 && !playing) {
        playing = true;
        let i = 0;
        const next = () => {
          steps[i++].classList.remove('is-off');
          if (i === steps.length) clearInterval(timer);
        };
        timer = window.setInterval(next, EVERY);
        next();
      } else if (!e.isIntersecting) {
        playing = false;
        clearInterval(timer);
        reset();
      }
    },
    { threshold: [0, 0.81] },
  ).observe(section);
}
