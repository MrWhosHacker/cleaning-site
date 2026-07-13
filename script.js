const menu=document.querySelector('.menu'),links=document.querySelector('.navlinks');
if(menu)menu.addEventListener('click',()=>{links.classList.toggle('open');menu.setAttribute('aria-expanded',links.classList.contains('open'))});
document.querySelectorAll('form').forEach(form=>form.addEventListener('submit',e=>{e.preventDefault();const notice=form.querySelector('.notice');if(notice){notice.style.display='block';notice.textContent='Thank you! Your request has been received. We’ll contact you shortly to confirm details.'}form.reset()}));
document.querySelectorAll('[data-year]').forEach(el=>el.textContent=new Date().getFullYear());
// Gentle scroll-in motion brings page sections to life.
const animated=document.querySelectorAll('.card,.service,.step,.family-banner,.visual,.form-card,.contact-panel');
animated.forEach(el=>el.classList.add('reveal'));
if('IntersectionObserver' in window){const observer=new IntersectionObserver(entries=>entries.forEach(entry=>{if(entry.isIntersecting){entry.target.classList.add('visible');observer.unobserve(entry.target)}}),{threshold:.12});animated.forEach(el=>observer.observe(el))}else{animated.forEach(el=>el.classList.add('visible'))}
