// Apply the saved theme before first paint, so there is no flash.
try { var t = localStorage.getItem('hn:theme'); if (t && t !== 'system') document.documentElement.dataset.theme = t; } catch (e) {}
