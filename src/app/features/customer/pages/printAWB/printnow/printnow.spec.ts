import { ComponentFixture, TestBed } from '@angular/core/testing';
import { Printnow } from './printnow';

describe('Printnow', () => {
  let component: Printnow;
  let fixture: ComponentFixture<Printnow>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [Printnow],
    }).compileComponents();

    fixture = TestBed.createComponent(Printnow);
    component = fixture.componentInstance;
    await fixture.whenStable();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });
});
