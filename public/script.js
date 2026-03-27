// Smooth scroll for nav links
document.querySelectorAll('a[href^="#"]').forEach((link) => {
  link.addEventListener('click', (e) => {
    const target = document.querySelector(link.getAttribute('href'));
    if (target) {
      e.preventDefault();
      target.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  });
});

// Copy phone number to clipboard
const copyBtn = document.getElementById('copy-number');
const toast = document.getElementById('toast');

if (copyBtn) {
  copyBtn.addEventListener('click', () => {
    navigator.clipboard.writeText('+15076099849').then(() => {
      toast.classList.add('show');
      setTimeout(() => toast.classList.remove('show'), 2500);
    });
  });
}
