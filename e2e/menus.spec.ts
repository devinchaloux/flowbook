import type { Page } from '@playwright/test';
import { expect, menu, newWorkbook, node, nodes, test, typeLabel } from './fixtures';

const MENUS = ['File', 'Edit', 'View', 'Insert', 'Arrange', 'Help'];
const menuButton = (page: Page, name: string) =>
  page.getByRole('menubar').getByRole('menuitem', { name, exact: true });

/** Every shortcut shown in the app bar's menus. */
async function shortcutsInMenus(page: Page) {
  const keys: string[] = [];
  for (const name of MENUS) {
    await menuButton(page, name).click();
    keys.push(...(await page.getByRole('menu', { name }).locator('.menu-key').allInnerTexts()));
    await page.keyboard.press('Escape');
  }
  return keys;
}

test.describe('App bar menus', () => {
  test('every command is in a menu, with its shortcut', async ({ page }) => {
    await newWorkbook(page);
    await page.keyboard.press('Enter');
    await typeLabel(page, 'Contact created');
    const keys = await shortcutsInMenus(page);
    const mod = process.platform === 'darwin' ? '⌘' : 'Ctrl';
    for (const shortcut of [
      `${mod}+O`,
      `${mod}+S`,
      `${mod}+Shift+S`,
      `${mod}+Z`,
      `${mod}+Shift+Z`,
      `${mod}+X`,
      `${mod}+C`,
      `${mod}+V`,
      `${mod}+D`,
      'Delete',
      `${mod}+A`,
      `${mod}+F`,
      'F2',
      '/',
      'Alt+Enter',
      `${mod}+=`,
      `${mod}+−`,
      `${mod}+0`,
      'Shift+1',
      'Shift+2',
      'Tab',
      `${mod}+G`,
      `${mod}+Shift+G`,
      '?',
    ])
      expect(keys, `a menu shows ${shortcut}`).toContain(shortcut);

    // And the shortcuts list mentions F10, the way to the menus from the keyboard.
    await page.keyboard.press('?');
    await expect(page.getByRole('dialog', { name: 'Keyboard shortcuts' })).toContainText('F10');
  });

  test('the menus work from the keyboard, like a desktop menu bar', async ({ page }) => {
    await newWorkbook(page);
    await page.keyboard.press('Enter');
    await typeLabel(page, 'Contact created');

    // F10 goes to File; the arrow keys move along the bar and open menus.
    await page.keyboard.press('F10');
    await expect(menuButton(page, 'File')).toBeFocused();
    await page.keyboard.press('ArrowRight');
    await page.keyboard.press('ArrowRight');
    await page.keyboard.press('ArrowRight');
    await expect(menuButton(page, 'Insert')).toBeFocused();
    await page.keyboard.press('ArrowDown');
    const insert = page.getByRole('menu', { name: 'Insert' });
    await expect(insert.getByRole('menuitem', { name: 'Next step' })).toBeFocused();
    // Left and right move to the next menu while one is open; Esc closes it.
    await page.keyboard.press('ArrowRight');
    await expect(page.getByRole('menu', { name: 'Arrange' })).toBeVisible();
    await page.keyboard.press('ArrowLeft');
    await expect(insert).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(insert).toHaveCount(0);
    await expect(menuButton(page, 'Insert')).toBeFocused();

    // Typing a letter jumps to an item; Enter runs it: a Decision after the selected step.
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('d');
    await expect(insert.getByRole('menuitem', { name: 'Decision' })).toBeFocused();
    await page.keyboard.press('Enter');
    await typeLabel(page, 'Has an owner?');
    await expect(node(page, 'Has an owner?')).toHaveAttribute('data-node-type', 'decision');
    // With its Yes and No, like any question.
    await expect(nodes(page)).toHaveCount(4);
  });

  test('commands from the menus change the sheet, and Undo takes them back', async ({ page }) => {
    await newWorkbook(page);
    await page.keyboard.press('Enter');
    await typeLabel(page, 'German team', 'Tab');
    await typeLabel(page, 'English team');
    await page.keyboard.press('ControlOrMeta+a');
    await menu(page, 'Arrange', 'Group');
    await typeLabel(page, 'EMEA');
    await expect(page.getByTestId('container')).toHaveCount(1);
    // Naming the group is one step back, making it another.
    await menu(page, 'Edit', 'Undo');
    await menu(page, 'Edit', 'Undo');
    await expect(page.getByTestId('container')).toHaveCount(0);

    // Disabled commands look it and do nothing.
    await page.keyboard.press('Escape');
    await page.locator('.react-flow__pane').click({ position: { x: 20, y: 20 } });
    await menuButton(page, 'Arrange').click();
    await expect(page.getByRole('menuitem', { name: 'Group', exact: true })).toBeDisabled();
    // Aligning is for Freeform sheets; Tidy ones place the steps.
    await expect(page.getByRole('menuitem', { name: 'Align left' })).toHaveCount(0);
    await page.keyboard.press('Escape');

    await menu(page, 'View', 'Zoom to 100%');
    await expect(page.getByRole('toolbar', { name: 'Zoom' })).toContainText('100%');
    await menu(page, 'Edit', 'Find…');
    await expect(page.getByRole('textbox', { name: 'Find steps' })).toBeFocused();
  });

  test('a new workbook asks for its first save; after that it saves as you go', async ({
    page,
    files,
  }) => {
    await newWorkbook(page);
    const first = page.getByRole('button', { name: 'Save to computer' });
    await expect(first).toHaveCount(0);
    await page.keyboard.press('Enter');
    await typeLabel(page, 'Contact created');
    await expect(page.getByText('Not saved yet')).toBeVisible();
    await first.click();
    await expect(page.getByText(/^Saved /)).toBeVisible();
    await expect(first).toHaveCount(0);
    const name = await files.lastSuggested();

    // Autosave is on, and lives in the File menu now.
    await menuButton(page, 'File').click();
    await expect(page.getByRole('menuitemcheckbox', { name: 'Autosave' })).toHaveAttribute(
      'aria-checked',
      'true',
    );
    await page.keyboard.press('Escape');
    await page.keyboard.press('Escape');
    await page.keyboard.press('Enter');
    await typeLabel(page, 'Assign owner');
    await expect
      .poll(async () => (await files.json(name)).sheets[0].nodes.length, { timeout: 10_000 })
      .toBe(2);
  });
});
