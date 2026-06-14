// Particle Class representing individual visual elements
class Particle {
  constructor(x, y, color, speedMultiplier = 1) {
    this.x = x;
    this.y = y;
    this.color = color;
    
    // Random velocity vector
    const angle = Math.random() * Math.PI * 2;
    const speed = (0.5 + Math.random() * 3.5) * speedMultiplier;
    this.vx = Math.cos(angle) * speed;
    this.vy = Math.sin(angle) * speed;
    
    // Properties
    this.size = 2 + Math.random() * 4;
    this.alpha = 1;
    this.decay = 0.015 + Math.random() * 0.02; // Fade speed
    this.gravity = 0.03; // Slight downward gravitational pull
  }

  update() {
    this.x += this.vx;
    this.y += this.vy;
    this.vy += this.gravity;
    this.alpha -= this.decay;
    if (this.size > 0.1) this.size -= 0.05;
  }

  draw(ctx) {
    ctx.save();
    ctx.globalAlpha = this.alpha;
    ctx.fillStyle = this.color;
    ctx.shadowBlur = 10;
    ctx.shadowColor = this.color;
    
    ctx.beginPath();
    ctx.arc(this.x, this.y, this.size, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }
}

// Particle System to manage all particles
export class ParticleSystem {
  constructor() {
    this.particles = [];
  }

  spawnExplosion(x, y, color, count = 12, speedMultiplier = 1) {
    for (let i = 0; i < count; i++) {
      this.particles.push(new Particle(x, y, color, speedMultiplier));
    }
  }

  spawnTrail(x, y, color) {
    // Ball trails should decay very quickly and have no initial velocity
    const p = new Particle(x, y, color, 0);
    p.vx = (Math.random() - 0.5) * 0.5;
    p.vy = (Math.random() - 0.5) * 0.5;
    p.decay = 0.05;
    p.size = 3;
    p.gravity = 0;
    this.particles.push(p);
  }

  update() {
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const p = this.particles[i];
      p.update();
      if (p.alpha <= 0) {
        this.particles.splice(i, 1);
      }
    }
  }

  draw(ctx) {
    this.particles.forEach(p => p.draw(ctx));
  }

  clear() {
    this.particles = [];
  }
}

// Screen Shake helper for physical impact effects
export class ScreenShake {
  constructor() {
    this.intensity = 0;
    this.duration = 0;
    this.offsetX = 0;
    this.offsetY = 0;
    this.enabled = true;
  }

  trigger(intensity = 5, duration = 15) {
    if (!this.enabled) return;
    this.intensity = intensity;
    this.duration = duration;
  }

  update() {
    if (this.duration > 0) {
      this.offsetX = (Math.random() - 0.5) * this.intensity;
      this.offsetY = (Math.random() - 0.5) * this.intensity;
      this.duration--;
      // Dampen shake slowly
      this.intensity *= 0.92;
    } else {
      this.offsetX = 0;
      this.offsetY = 0;
    }
  }

  apply(ctx) {
    if (this.duration > 0) {
      ctx.translate(this.offsetX, this.offsetY);
    }
  }
}
