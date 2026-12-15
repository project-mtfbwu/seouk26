// Apply the saved theme before first paint, so there is no flash.
try { var t = localStorage.getItem('sk:theme'); if (t && t !== 'system') document.documentElement.dataset.theme = t;   if (localStorage.getItem('sk:font') === 'system') document.documentElement.classList.add('font-system'); } catch (e) {}
