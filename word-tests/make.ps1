# Makes test documents in Word itself and saves Word's own PDF beside every .docx in this folder. Only a new, hidden Word is used.
param([string]$Dir = $PSScriptRoot, [switch]$PdfOnly)
$ErrorActionPreference = 'Continue'
$w = New-Object -ComObject Word.Application; $w.Visible = $false; $w.DisplayAlerts = 0
$lorem = 'The parties agree that the services described in this agreement shall be provided with reasonable skill and care, and that all invoices are payable within thirty days of receipt unless a different period has been agreed in writing by both parties. '
function Try-Do($what, [scriptblock]$do) { try { & $do } catch { Write-Output ("not made: " + $what + ": " + $_.Exception.Message) } }
function Add-Text($d, $text, $style = 'Normal') { $p = $d.Paragraphs.Add(); $p.Range.Text = $text; $p.Style = $style; $p.Range.InsertParagraphAfter(); $d.Paragraphs.Item($d.Paragraphs.Count - 1) }
function End-Range($d) { $r = $d.Content; $r.Collapse(0); $r }
function Save-Doc($d, $name) { $f = Join-Path $Dir "$name.docx"; $d.SaveAs2($f, 12); $d.Close(0) }
Add-Type -AssemblyName System.Drawing
$logo = Join-Path $Dir 'logo.png'; $b = New-Object System.Drawing.Bitmap 600, 300; $g = [System.Drawing.Graphics]::FromImage($b); $g.Clear([System.Drawing.Color]::Teal); $g.FillEllipse([System.Drawing.Brushes]::Orange, 180, 30, 240, 240); $b.Save($logo); $g.Dispose(); $b.Dispose()
if (-not $PdfOnly) {
  # --- letter
  $d = $w.Documents.Add()
  Try-Do 'letter header' { $h = $d.Sections(1).Headers(1); $h.Range.Text = "Example Trading LLC`tOffice 1204, Example Tower`tDubai, UAE"; $null = $h.Shapes.AddPicture($logo, $false, $true, 380, -20, 90, 45) }
  Try-Do 'letter footer' { $f = $d.Sections(1).Footers(1); $null = $f.PageNumbers.Add(2) }
  $null = Add-Text $d '28 December 2026'; $null = Add-Text $d 'Dear Sir or Madam,'; $null = Add-Text $d ($lorem * 2)
  foreach ($x in 'First point of the letter', 'Second point, a little longer than the first one so that it needs more than one line on the page of this letter', 'Third point') { $null = Add-Text $d $x 'List Bullet' }
  $null = Add-Text $d ($lorem * 2)
  foreach ($x in 'First step', 'Second step', 'Third step') { $null = Add-Text $d $x 'List Number' }
  Try-Do 'letter table' { $t = $d.Tables.Add((End-Range $d), 5, 4); $t.Style = 'Grid Table 4 - Accent 1'; for ($r = 1; $r -le 5; $r++) { for ($c = 1; $c -le 4; $c++) { $t.Cell($r, $c).Range.Text = $(if ($r -eq 1) { @('Item', 'Description', 'Quantity', 'Amount')[$c - 1] } else { @("$($r-1)", 'Cotton shirts, white, assorted sizes', '120', '3,600.00')[$c - 1] }) } } }
  $null = Add-Text $d ''; $null = Add-Text $d 'Yours faithfully,'; $null = Add-Text $d 'General Manager'
  Save-Doc $d 'n1-letter'
  # --- report
  $d = $w.Documents.Add()
  Try-Do 'headings with numbers' { $lt = $w.ListGalleries.Item(3).ListTemplates.Item(1); for ($i = 1; $i -le 3; $i++) { $l = $lt.ListLevels.Item($i); $l.NumberFormat = @('%1', '%1.%2', '%1.%2.%3')[$i - 1]; $l.NumberStyle = 0; $l.TrailingCharacter = 0; $l.NumberPosition = 0; $l.TextPosition = 36; $l.TabPosition = 36; $l.LinkedStyle = "Heading $i" } }
  $null = Add-Text $d 'Yearly report' 'Title'; $null = Add-Text $d 'For the board' 'Subtitle'; $null = Add-Text $d 'TOCHERE'
  for ($i = 1; $i -le 4; $i++) { $null = Add-Text $d "Chapter number $i" 'Heading 1'; $null = Add-Text $d ($lorem * 3); for ($j = 1; $j -le 2; $j++) { $null = Add-Text $d "Part $j of the chapter" 'Heading 2'; $p = Add-Text $d ($lorem * 4); $p.Format.Alignment = 3; Try-Do 'footnote' { $r = $p.Range; $r.SetRange($r.Start + 60, $r.Start + 60); $null = $d.Footnotes.Add($r, [ref][System.Reflection.Missing]::Value, "Note for chapter $i, part $j. See the schedule at the end of the report.") } }; $null = Add-Text $d 'A quotation in its own style, to see how the space around it is treated.' 'Intense Quote' }
  Try-Do 'chart' { $s = $d.InlineShapes.AddChart2(201, 51, (End-Range $d)); Start-Sleep 3; $s.Chart.ChartData.Workbook.Close() }
  $null = Add-Text $d ''; Try-Do 'caption' { $null = Add-Text $d 'Figure 1: Sales by quarter' 'Caption' }
  Try-Do 'smartart' { $null = $d.InlineShapes.AddSmartArt($w.SmartArtLayouts.Item(1), (End-Range $d)) }
  Try-Do 'landscape' { $r = End-Range $d; $r.InsertBreak(2); $s = $d.Sections($d.Sections.Count); $s.PageSetup.Orientation = 1; $t = $d.Tables.Add((End-Range $d), 26, 6); $t.Style = 'List Table 3 - Accent 2'; $t.Rows(1).HeadingFormat = -1; for ($r = 1; $r -le 26; $r++) { for ($c = 1; $c -le 6; $c++) { $t.Cell($r, $c).Range.Text = $(if ($r -eq 1) { "Column $c" } else { "Row $r value $c" }) } } }
  Try-Do 'contents' { $r = $d.Content; $f = $r.Find; if ($f.Execute('TOCHERE')) { $r.Text = ''; $null = $d.TablesOfContents.Add($r, $true, 1, 2) }; $d.TablesOfContents.Item(1).Update() }
  Try-Do 'watermark' { $h = $d.Sections(1).Headers(1); $s = $h.Shapes.AddTextEffect(0, 'CONFIDENTIAL', 'Calibri', 1, 0, 0, 0, 0); $s.TextEffect.NormalizedHeight = 0; $s.Line.Visible = 0; $s.Fill.ForeColor.RGB = 12632256; $s.Fill.Transparency = .5; $s.Rotation = 315; $s.LockAspectRatio = -1; $s.Height = 90; $s.Width = 520; $s.WrapFormat.Type = 3; $s.RelativeHorizontalPosition = 0; $s.RelativeVerticalPosition = 0; $s.Left = -999995; $s.Top = -999995 }
  Try-Do 'page x of y' { $r = $d.Sections(1).Footers(1).Range; $r.Text = 'Page '; $r.ParagraphFormat.Alignment = 1; $r.Collapse(0); $null = $d.Fields.Add($r, 33); $r = $d.Sections(1).Footers(1).Range; $r.InsertAfter(' of '); $r.Collapse(0); $null = $d.Fields.Add($r, 26) }
  Save-Doc $d 'n2-report'
  # --- flyer
  $d = $w.Documents.Add()
  $null = Add-Text $d 'Flyer with pictures and boxes' 'Heading 1'; $p1 = Add-Text $d ($lorem * 4); $p2 = Add-Text $d ($lorem * 4); $p3 = Add-Text $d ($lorem * 4); $p4 = Add-Text $d ($lorem * 6)
  Try-Do 'picture square' { $s = $d.Shapes.AddPicture($logo, $false, $true, 0, 10, 160, 80, $p1.Range); $s.WrapFormat.Type = 0 }
  Try-Do 'picture tight right' { $s = $d.Shapes.AddPicture($logo, $false, $true, 300, 10, 150, 75, $p2.Range); $s.WrapFormat.Type = 1 }
  Try-Do 'text box' { $s = $d.Shapes.AddTextbox(1, 150, 14, 150, 70, $p3.Range); $s.TextFrame.TextRange.Text = "Call us today`r+971 4 000 0000"; $s.Fill.ForeColor.RGB = 13431551; $s.WrapFormat.Type = 0 }
  Try-Do 'columns' { $r = $p4.Range; $r.Collapse(1); $r.InsertBreak(3); $s = $d.Sections($d.Sections.Count); $s.PageSetup.TextColumns.SetCount(2); $s.PageSetup.TextColumns.LineBetween = -1 }
  Try-Do 'last part' { $r = End-Range $d; $r.InsertBreak(3); $d.Sections($d.Sections.Count).PageSetup.TextColumns.SetCount(1) }
  Try-Do 'shapes' { $p = Add-Text $d 'Shapes below this line.'; $i = 0; foreach ($k in 1, 5, 9, 33, 92, 10) { $s = $d.Shapes.AddShape($k, 10 + 75 * $i, 26, 65, 50, $p.Range); $i++ } ; $s = $d.Shapes.AddTextEffect(0, 'Big offer', 'Arial', 28, -1, 0, 120, 100, $p.Range) }
  Try-Do 'borders' { foreach ($k in -1, -2, -3, -4) { $d.Sections(1).Borders.Item($k).LineStyle = 1; $d.Sections(1).Borders.Item($k).LineWidth = 12 } }
  Save-Doc $d 'n3-flyer'
  # --- Arabic (written as codes, so the encoding of this file does not matter)
  $d = $w.Documents.Add()
  function Ar([string]$codes) { -join ($codes -split ' ' | ForEach-Object { if ($_ -eq '_') { ' ' } elseif ($_ -match '^=') { $_.Substring(1) } else { [char][Convert]::ToInt32($_, 16) } }) }
  $peace = '627 644 633 627 62F 629 _ 634 631 643 629 _ 627 644 645 62B 627 644 _ 644 644 62A 62C 627 631 629 _ 627 644 639 627 645 629'
  $body = '646 648 62F _ 625 641 627 62F 62A 643 645 _ 628 623 646 646 627 _ 642 62F _ 627 633 62A 644 645 646 627 _ 637 644 628 643 645 _ 631 642 645 _ =1234 _ 648 641 642 _ 627 644 639 642 62F _ =(Contract _ =No. _ =QP-2026) _ 627 644 645 624 631 62E _ 641 64A _ =15/12/2026 _ 628 642 64A 645 629 _ =12,450.75 _ 62F 631 647 645'
  Try-Do 'arabic text' { foreach ($k in 1..4) { $p = Add-Text $d $(if ($k -eq 1) { Ar $peace } else { ((Ar $body) + '. ') * 3 }); $p.Range.LanguageID = 14337; $p.Format.ReadingOrder = 0; $p.Range.RtlRun(); if ($k -eq 1) { $p.Range.Font.BoldBi = $true; $p.Range.Font.SizeBi = 16 }; if ($k -eq 3) { $p.Format.Alignment = 3 } } }
  Try-Do 'arabic table' { $t = $d.Tables.Add((End-Range $d), 3, 3); $t.Style = 'Table Grid'; $t.TableDirection = 0; for ($r = 1; $r -le 3; $r++) { for ($c = 1; $c -le 3; $c++) { $q = $t.Cell($r, $c).Range; $q.Text = $(if ($c -eq 2) { Ar $peace } else { "$r$c" }); $q.ParagraphFormat.ReadingOrder = 0; $q.RtlRun() } } }
  Save-Doc $d 'n4-arabic'
  # --- small things
  $d = $w.Documents.Add()
  Try-Do 'drop cap' { $p = Add-Text $d ($lorem * 3); $p.DropCap.Position = 1; $p.DropCap.LinesToDrop = 3 }
  Try-Do 'equation' { $p = Add-Text $d 'x = (-b +- sqrt(b^2 - 4ac))/2a'; $r = $p.Range; $null = $d.OMaths.Add($r); $d.OMaths.BuildUp() }
  Try-Do 'tabs' { $p = Add-Text $d "Room rent`t1,250.00"; $null = $p.TabStops.Add(450, 2, 1); $p = Add-Text $d "Left`tCenter`tRight"; $null = $p.TabStops.Add(225, 1); $null = $p.TabStops.Add(450, 2) }
  Try-Do 'small caps and more' { $p = Add-Text $d 'Small caps, all caps, wide letters, raised letters'; $p.Range.Words(1).Font.SmallCaps = 1; $p.Range.Words(4).Font.AllCaps = 1; $p.Range.Words(7).Font.Spacing = 2; $p.Range.Words(10).Font.Position = 4 }
  Try-Do 'wide table' { $t = $d.Tables.Add((End-Range $d), 3, 5); $t.Borders.Enable = 1; $t.AllowAutoFit = $true; $texts = 'No', 'A long description that needs the room of a wide column', 'Unit', 'Quantity', 'Total amount in AED'; for ($c = 1; $c -le 5; $c++) { $t.Cell(1, $c).Range.Text = $texts[$c - 1]; $t.Cell(2, $c).Range.Text = "$c" }; $t.AutoFitBehavior(1); $t.Cell(3, 1).Merge($t.Cell(3, 4)); $t.Cell(3, 1).Range.Text = 'Total' }
  Try-Do 'cover page' { $w.Templates.LoadBuildingBlocks(); foreach ($tp in $w.Templates) { if ($tp.Name -eq 'Built-In Building Blocks.dotx') { $r = $d.Range(0, 0); $null = $tp.BuildingBlockEntries.Item('Austin').Insert($r, $true) } } }
  Save-Doc $d 'n5-small'
}
foreach ($f in Get-ChildItem $Dir -Filter *.docx | Where-Object { $_.Name -notlike '~*' }) { Try-Do "PDF of $($f.Name)" { $d = $w.Documents.Open($f.FullName, $false, $true, $false); $d.ExportAsFixedFormat([IO.Path]::ChangeExtension($f.FullName, '.pdf'), 17); $d.Close(0); Write-Output "PDF of $($f.Name)" } }
$w.Quit(0); [void][Runtime.InteropServices.Marshal]::ReleaseComObject($w)
