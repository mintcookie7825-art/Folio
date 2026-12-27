"""Build the built-in, self-contained illustrative paper. Requires reportlab."""
from math import cos, sin
from random import Random
from pathlib import Path
from reportlab.pdfgen.canvas import Canvas
from reportlab.lib.colors import HexColor
from reportlab.lib.styles import ParagraphStyle
from reportlab.platypus import Paragraph
from reportlab.lib.enums import TA_JUSTIFY

root = Path(__file__).resolve().parents[1]
c = Canvas(str(root / 'public/sample.pdf'), pagesize=(612,792), invariant=1)
c.setTitle('Visualizing High-Dimensional Data')
c.setAuthor('Folio • Sample paper')
ink = '#15151b'
palette = ['#3476e5','#f58a22','#12ae91','#d8537a','#8551cd','#0aafd1','#e84b39','#6eb632','#5360bd','#f4b619']
def txt(x,t,string,size=12,face='Times-Roman',align='left',color=ink):
    c.setFont(face,size)
    c.setFillColor(HexColor(color))
    {'left': c.drawString, 'center': c.drawCentredString, 'right': c.drawRightString}[align](x,792-t,string)
def line(x,y,x2,y2,w=.6,color=ink):
    c.setStrokeColor(HexColor(color))
    c.setLineWidth(w)
    c.line(x,792-y,x2,792-y2)
def body(t,string,x=65,width=482,size=12,lead=16):
    p=Paragraph(string,ParagraphStyle('p',fontName='Times-Roman',fontSize=size,leading=lead,alignment=TA_JUSTIFY,textColor=HexColor(ink)))
    _,h=p.wrap(width,1000)
    p.drawOn(c,x,792-t-h)
    return t+h+10
def section(t,heading):
    txt(65,t+18,heading,16,'Times-Bold')
    return t+28
def close(num):
    txt(306,759,str(num),10,'Times-Roman','center')
    c.showPage()
def top(num):
    txt(65,37,'Visualizing High-Dimensional Data',10,'Times-Italic')
    txt(547,37,'Folio Research Notes     /     Sample paper',9,'Times-Italic','right')
    line(65,46,547,46,.4)
    return 60

def scatter(x,t,kind,k=1,seed=0):
    rng=Random(70+seed)
    clusters=[
        [(48,56,0),(88,39,.4),(74,78,1),(62,41,.5),(101,68,2.1),(63,89,1.6),(95,82,1.5),(102,54,.1),(46,75,2.3),(81,61,.3)],
        [(24,58,2.0),(90,19,.5),(54,99,.2),(55,25,2.7),(126,56,1.3),(86,76,-.7),(119,99,-.5),(52,65,1.2),(21,96,-.8),(94,49,2.6)],
        [(33,37,-.65),(110,26,.5),(81,105,.25),(69,22,.2),(124,72,2.1),(51,77,-.95),(110,100,2.4),(79,53,1.6),(21,88,-1.2),(102,61,-1.1)]
    ][kind]
    line(x,t+2*k,x,t+124*k,.55,'#999da6')
    line(x,t+124*k,x+150*k,t+124*k,.55,'#999da6')
    pts=[]
    for j,(cx,cy,ang) in enumerate(clusters):
        for i in range(155):
            a,b=rng.gauss(0,1),rng.gauss(0,1)
            if not kind:
                u,v=15*a,10*b+.7*a*a
            elif kind==1:
                u,v=6.9*a,4.8*b+.8*a*a
            else:
                u,v=8*a,3.2*b+1.9*a*a
            px,py=cx+u*cos(ang)-v*sin(ang),cy+u*sin(ang)+v*cos(ang)
            if 2<px<149 and 1<py<122: pts.append((px,py,j))
    rng.shuffle(pts)
    c.saveState()
    c.setFillAlpha(.81)
    for px,py,j in pts:
        c.setFillColor(HexColor(palette[j]),alpha=.81)
        c.circle(x+px*k,792-(t+py*k),(.88 if not kind else .90)*k,fill=1,stroke=0)
    c.restoreState()

line(65,49,547,49,2.6)
txt(306,86,'Visualizing High-Dimensional Data',27,'Times-Bold','center')
line(65,103,547,103,1)
txt(306,134,'A Comparative Study of PCA, t-SNE, and UMAP',15,'Times-Italic','center')
txt(306,157,'Folio Research Group',12,'Times-Bold','center')
txt(306,198,'Abstract',15,'Times-Bold','center')
t=body(210,'Dimensionality reduction is an essential tool for understanding complex, high-dimensional datasets. In this paper, we compare three widely used techniques: Principal Component Analysis (PCA), t-distributed Stochastic Neighbor Embedding (t-SNE), and Uniform Manifold Approximation and Projection (UMAP). Using a synthetic example, we examine how these methods represent local neighborhoods and global structure. Our analysis illustrates why a visually compelling separation between clusters requires careful interpretation.',86,440,12,15.6)
for i,name in enumerate(['(a)  PCA','(b)  t-SNE','(c)  UMAP']):
    scatter(65+166*i,t+4,i)
    txt(140+166*i,t+149,name,12,'Times-Bold','center')
t=body(t+162,'<b>Figure 1:</b> Two-dimensional views of ten synthetic groups. Colors identify the same groups across panels. The three illustrative layouts emphasize different aspects of the data.',size=11,lead=14)
t=section(t+6,'1     Introduction')
t=body(t,'Many datasets have more features than we can display on a screen. A single observation might be represented by hundreds of gene expression values, thousands of pixel intensities, or the coordinates of a learned embedding. To explore these observations, we often begin by constructing a two-dimensional map.')
t=body(t,'The challenge is that every map must leave something out. A representation that preserves overall variation can obscure small neighborhoods. Conversely, a map that makes local groups easy to see can distort the distances between them. We use the example in Figure 1 to examine how the choice of projection shapes the questions a reader can answer.')
print(1,t)
close(1)
sections=[
('2     Projection methods',[
('2.1    Principal component analysis','A linear projection gives each point a pair of coordinates obtained from the same two weighted sums of features. PCA chooses the first direction to explain the largest possible variance in the centered data. It then chooses a perpendicular direction that explains the largest remaining variance.','As a simple example, suppose two features both measure the size of an object. Their average may capture most of the variation in the sample. The difference between them could encode an unusual shape. A projection dominated by size will give that shape less visual prominence.'),
('2.2    Stochastic neighbor embedding','Instead of projecting onto a pair of fixed directions, t-SNE constructs a probability distribution over neighbors. The method gives nearby pairs more weight and searches for a layout in which their low-dimensional similarities agree with those weights.','This changes the meaning of the empty space between groups. Once two points have very low similarity, the objective may give little information about how far apart they should be drawn. We therefore examine the identities of neighbors before comparing distances between islands.'),
('2.3    Manifold approximation','UMAP represents local relationships with a weighted graph. Each point has its own distance scale, so neighborhoods can adapt to differences in density. A low-dimensional arrangement is then optimized to represent the graph.','A neighborhood size controls how widely the algorithm looks when building connections. Smaller settings can emphasize fine distinctions. Larger settings can connect regions through a common set of intermediate observations. Both views can be useful when their assumptions are explicit.')]),
('3     An illustrative comparison',[
('3.1    Constructing the example','Consider a collection of objects described by position, texture, and color. We assign each object a group label for the sole purpose of coloring the final map. The label is held apart from the list of features used to construct the view.','The diagrams in this note are synthetic illustrations. They were drawn to demonstrate how different layouts can alter a reading of the same groups. They are not measurements of algorithm performance or the output of a benchmark experiment.'),
('3.2    Reading local structure','In the middle panel of Figure 1, observations with a common label often appear close together. This pattern motivates a question about shared features. We would inspect representative observations and examine whether the neighbors we see also occur in the original space.','The first panel gives a complementary view. Several colors overlap in the center, so a reader might miss distinctions that occur in directions outside the projection. Overlap alone does not establish that the labels are indistinguishable.'),
('3.3    Comparing views','One way to compare projections is to select a reference point and trace its closest neighbors across panels. A relationship that survives a change in method merits further investigation. A relationship unique to one view deserves additional checks.','A useful investigation records both agreements and disagreements. In particular, a group can remain coherent in two views even when its apparent position changes dramatically.')]),
('4     Evaluating a representation',[
('4.1    Neighborhood overlap','Choose an observation and list its k nearest neighbors in the original space. Repeat the operation in the projected space. The number of shared neighbors divided by k is a local measure of agreement. Compute this value for many observations to see where the projection works well.','For example, suppose six of the ten closest observations in a map are also among the ten closest in the input. The overlap score is 0.6 for that observation. An average across the sample could conceal a much lower score for a smaller group.'),
('4.2    Sensitivity to assumptions','Before interpreting a gap, consider how measurements were scaled. If one feature spans thousands of units while another varies by a fraction, a distance calculation may give disproportionate influence to the former.','Repeat the analysis with plausible scaling choices and neighborhood sizes. For stochastic methods, explore different initial conditions. Keep a record of which conclusions were stable and which depended on a particular view.'),
('4.3    Distances at different scales','Compare the ordering of distances for nearby, intermediate, and distant pairs separately. A single summary number can be dominated by the many pairs that lie far apart. A study focused on a local transition may be better served by a small set of targeted checks.','The appropriate metric follows from the scientific question. A map for finding unusual examples and one for studying continuous trajectories may require different kinds of evidence.')]),
('5     Discussion and conclusions',[
('5.1    Matching the method to the question','For a broad view of dominant variation, a linear projection is a useful starting point. When the scientific question concerns neighborhoods, graph-based or probabilistic representations can reveal additional relationships worth checking.','In practice, we would put two or more maps beside one another, keep the color scale consistent, and select a few representative observations to follow. This makes a comparison more informative than judging each map in isolation.'),
('5.2    Limitations','Our example uses schematic layouts and known labels. Real observations may carry uncertain labels, missing values, or measurement artifacts. An apparent boundary can reflect a change in data collection rather than a difference in the underlying objects.','No ranking of algorithms follows from these figures. A meaningful comparison would specify the data, preprocessing, implementation, hyperparameters, and evaluation criteria before drawing conclusions.'),
('5.3    Conclusion','A projection is useful when its visual patterns lead to questions that can be checked against the source data. PCA emphasizes directions of variance, while t-SNE and UMAP give more attention to local relationships. A combination of views can help distinguish stable structure from features of a particular drawing.','For each discovery, record what was visible in the map, how it changed under alternative settings, and what independent evidence supported the interpretation. This record turns an exploratory picture into a reproducible line of inquiry.')])]
for num,(name,parts) in enumerate(sections,2):
    t=section(top(num),name)
    for index,(sub,p,q) in enumerate(parts):
        txt(65,t+18,sub,13,'Times-Bold')
        t=body(t+28,p)
        t=body(t,q)
        if num==3 and index==0:
            for i in range(3):
                scatter(65+166*i,t,i,.92,seed=18)
            t=body(t+122,'<b>Figure 2:</b> A second illustration with the same group colors and different point locations.',size=11,lead=13)
        if num==2 and index==0:
            txt(306,t+19,'z = (x - m) W',16,'Times-Italic','center')
            txt(540,t+19,'(1)',12,'Times-Roman','right')
            t=body(t+32,'Here x is an input row, m is the mean row, and the columns of W are the chosen directions.')
        if num==4 and index==0:
            line(84,t+6,528,t+6,1.2)
            for i,row in enumerate([['Observation','Neighbors','Shared','Overlap'],['A','10','6','0.60'],['B','10','8','0.80'],['C','10','4','0.40']]):
                for j,cell in enumerate(row): txt(145+110*j,t+22+i*19,cell,11,'Times-Bold' if i==0 else 'Times-Roman','center')
            line(84,t+28,528,t+28)
            line(84,t+86,528,t+86,1.2)
            t=body(t+94,'<b>Table 1:</b> Example neighborhood scores for three hypothetical observations.',size=11,lead=14)
    if num==5:
        line(65,697,547,697,.5)
        body(706,'<i>This sample paper was written for the Folio PDF reader. All figures and numerical examples are illustrative.</i>',size=10,lead=13)
    print(num,t)
    close(num)
c.save()
