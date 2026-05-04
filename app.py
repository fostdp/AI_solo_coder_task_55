import os
import csv
import io
from datetime import datetime, date, timedelta
from flask import Flask, render_template, request, redirect, url_for, flash, jsonify, make_response, Response
from flask_sqlalchemy import SQLAlchemy
from flask_login import LoginManager, UserMixin, login_user, login_required, logout_user, current_user
from werkzeug.security import generate_password_hash, check_password_hash
from werkzeug.utils import secure_filename
from config import Config

app = Flask(__name__)
app.config.from_object(Config)

db = SQLAlchemy(app)
login_manager = LoginManager(app)
login_manager.login_view = 'login'
login_manager.login_message = '请先登录'

if not os.path.exists(app.config['UPLOAD_FOLDER']):
    os.makedirs(app.config['UPLOAD_FOLDER'])


class User(UserMixin, db.Model):
    id = db.Column(db.Integer, primary_key=True)
    username = db.Column(db.String(80), unique=True, nullable=False)
    password_hash = db.Column(db.String(200), nullable=False)
    real_name = db.Column(db.String(80), nullable=False)
    role = db.Column(db.String(20), nullable=False, default='inspector')
    records = db.relationship('InspectionRecord', backref='inspector', lazy='dynamic')
    reported_tasks = db.relationship('RectificationTask', backref='reporter', foreign_keys='RectificationTask.reporter_id', lazy='dynamic')
    handled_tasks = db.relationship('RectificationTask', backref='handler', foreign_keys='RectificationTask.handler_id', lazy='dynamic')

    def set_password(self, password):
        self.password_hash = generate_password_hash(password)

    def check_password(self, password):
        return check_password_hash(self.password_hash, password)


class InspectionPoint(db.Model):
    id = db.Column(db.Integer, primary_key=True)
    name = db.Column(db.String(100), nullable=False)
    description = db.Column(db.String(200))
    svg_id = db.Column(db.String(50), unique=True, nullable=False)
    records = db.relationship('InspectionRecord', backref='point', lazy='dynamic')
    tasks = db.relationship('RectificationTask', backref='point', lazy='dynamic')


class InspectionRecord(db.Model):
    id = db.Column(db.Integer, primary_key=True)
    point_id = db.Column(db.Integer, db.ForeignKey('inspection_point.id'), nullable=False)
    inspector_id = db.Column(db.Integer, db.ForeignKey('user.id'), nullable=False)
    inspection_date = db.Column(db.Date, nullable=False, default=date.today)
    inspection_time = db.Column(db.Time, nullable=False, default=datetime.now().time)
    status = db.Column(db.String(20), nullable=False)
    description = db.Column(db.Text)
    image_path = db.Column(db.String(200))
    created_at = db.Column(db.DateTime, default=datetime.now)
    task = db.relationship('RectificationTask', backref='record', uselist=False)


class RectificationTask(db.Model):
    id = db.Column(db.Integer, primary_key=True)
    point_id = db.Column(db.Integer, db.ForeignKey('inspection_point.id'), nullable=False)
    record_id = db.Column(db.Integer, db.ForeignKey('inspection_record.id'), nullable=False)
    reporter_id = db.Column(db.Integer, db.ForeignKey('user.id'), nullable=False)
    handler_id = db.Column(db.Integer, db.ForeignKey('user.id'))
    
    status = db.Column(db.String(20), nullable=False, default='pending')
    hazard_description = db.Column(db.Text)
    hazard_image_path = db.Column(db.String(200))
    
    rectification_measure = db.Column(db.Text)
    rectification_result = db.Column(db.Text)
    rectification_image_path = db.Column(db.String(200))
    
    deadline = db.Column(db.Date)
    created_at = db.Column(db.DateTime, default=datetime.now)
    resolved_at = db.Column(db.DateTime)
    
    timelines = db.relationship('RectificationTimeline', backref='task', lazy='dynamic', order_by='RectificationTimeline.created_at')


class RectificationTimeline(db.Model):
    id = db.Column(db.Integer, primary_key=True)
    task_id = db.Column(db.Integer, db.ForeignKey('rectification_task.id'), nullable=False)
    user_id = db.Column(db.Integer, db.ForeignKey('user.id'), nullable=False)
    action = db.Column(db.String(50), nullable=False)
    description = db.Column(db.Text)
    created_at = db.Column(db.DateTime, default=datetime.now)
    
    user = db.relationship('User', backref='timelines')


@login_manager.user_loader
def load_user(user_id):
    return User.query.get(int(user_id))


def allowed_file(filename):
    return '.' in filename and \
           filename.rsplit('.', 1)[1].lower() in app.config['ALLOWED_EXTENSIONS']


def get_week_range(d=None):
    if d is None:
        d = date.today()
    start = d - timedelta(days=d.weekday())
    end = start + timedelta(days=6)
    return start, end


def init_db():
    db.create_all()
    
    if User.query.count() == 0:
        inspector1 = User(username='inspector1', real_name='张巡检', role='inspector')
        inspector1.set_password('123456')
        
        inspector2 = User(username='inspector2', real_name='李巡检', role='inspector')
        inspector2.set_password('123456')
        
        supervisor = User(username='admin', real_name='王主管', role='supervisor')
        supervisor.set_password('admin123')
        
        db.session.add_all([inspector1, inspector2, supervisor])
        db.session.commit()
    
    if InspectionPoint.query.count() == 0:
        points = [
            {'name': '脚手架区域', 'description': '南侧外墙脚手架', 'svg_id': 'scaffold'},
            {'name': '总配电箱', 'description': '工地入口总配电箱', 'svg_id': 'main-panel'},
            {'name': '分配电箱', 'description': '施工区分配电箱', 'svg_id': 'sub-panel'},
            {'name': '塔吊', 'description': '工地中央塔吊', 'svg_id': 'tower-crane'},
            {'name': '物料堆放区', 'description': '钢筋、模板堆放区', 'svg_id': 'material-zone'},
            {'name': '临时设施', 'description': '工人宿舍和办公室', 'svg_id': 'temp-facility'},
        ]
        
        for point_data in points:
            point = InspectionPoint(**point_data)
            db.session.add(point)
        
        db.session.commit()


@app.route('/')
@login_required
def index():
    return render_template('index.html')


@app.route('/login', methods=['GET', 'POST'])
def login():
    if current_user.is_authenticated:
        return redirect(url_for('index'))
    
    if request.method == 'POST':
        username = request.form.get('username')
        password = request.form.get('password')
        
        user = User.query.filter_by(username=username).first()
        
        if user and user.check_password(password):
            login_user(user)
            next_page = request.args.get('next')
            return redirect(next_page or url_for('index'))
        else:
            flash('用户名或密码错误')
    
    return render_template('login.html')


@app.route('/logout')
@login_required
def logout():
    logout_user()
    return redirect(url_for('login'))


def get_point_status(point_id):
    pending_task = RectificationTask.query.filter_by(
        point_id=point_id
    ).filter(RectificationTask.status != 'resolved').first()
    
    if pending_task:
        return 'hazard'
    
    latest_record = InspectionRecord.query.filter_by(
        point_id=point_id,
        inspection_date=date.today()
    ).order_by(InspectionRecord.created_at.desc()).first()
    
    if latest_record:
        return latest_record.status
    
    return 'pending'


@app.route('/api/points')
@login_required
def get_points():
    points = InspectionPoint.query.all()
    result = []
    for point in points:
        status = get_point_status(point.id)
        latest_record = InspectionRecord.query.filter_by(
            point_id=point.id,
            inspection_date=date.today()
        ).order_by(InspectionRecord.created_at.desc()).first()
        
        pending_task = RectificationTask.query.filter_by(
            point_id=point.id
        ).filter(RectificationTask.status != 'resolved').first()
        
        point_data = {
            'id': point.id,
            'name': point.name,
            'description': point.description,
            'svg_id': point.svg_id,
            'status': status,
            'has_pending_task': pending_task is not None,
            'task_status': pending_task.status if pending_task else None,
            'latest_record': {
                'inspector': latest_record.inspector.real_name if latest_record else None,
                'time': latest_record.inspection_time.strftime('%H:%M') if latest_record else None,
                'description': latest_record.description if latest_record else None
            } if latest_record else None
        }
        result.append(point_data)
    
    return jsonify(result)


@app.route('/api/point/<int:point_id>')
@login_required
def get_point(point_id):
    point = InspectionPoint.query.get_or_404(point_id)
    status = get_point_status(point_id)
    latest_record = InspectionRecord.query.filter_by(
        point_id=point.id,
        inspection_date=date.today()
    ).order_by(InspectionRecord.created_at.desc()).first()
    
    pending_task = RectificationTask.query.filter_by(
        point_id=point.id
    ).filter(RectificationTask.status != 'resolved').first()
    
    result = {
        'id': point.id,
        'name': point.name,
        'description': point.description,
        'svg_id': point.svg_id,
        'status': status,
        'has_pending_task': pending_task is not None,
        'task_id': pending_task.id if pending_task else None,
        'latest_record': {
            'inspector': latest_record.inspector.real_name if latest_record else None,
            'time': latest_record.inspection_time.strftime('%H:%M') if latest_record else None,
            'description': latest_record.description if latest_record else None,
            'image_url': url_for('static', filename='uploads/' + latest_record.image_path) if latest_record and latest_record.image_path else None
        } if latest_record else None
    }
    
    return jsonify(result)


@app.route('/api/record/<int:point_id>', methods=['POST'])
@login_required
def add_record(point_id):
    point = InspectionPoint.query.get_or_404(point_id)
    
    status = request.form.get('status')
    description = request.form.get('description', '')
    image_path = None
    
    if 'image' in request.files:
        file = request.files['image']
        if file and file.filename and allowed_file(file.filename):
            filename = secure_filename(file.filename)
            timestamp = datetime.now().strftime('%Y%m%d%H%M%S')
            filename = f"{timestamp}_{filename}"
            file.save(os.path.join(app.config['UPLOAD_FOLDER'], filename))
            image_path = filename
    
    record = InspectionRecord(
        point_id=point.id,
        inspector_id=current_user.id,
        status=status,
        description=description,
        image_path=image_path
    )
    
    db.session.add(record)
    db.session.flush()
    
    if status == 'hazard':
        existing_task = RectificationTask.query.filter_by(
            point_id=point.id
        ).filter(RectificationTask.status != 'resolved').first()
        
        if not existing_task:
            task = RectificationTask(
                point_id=point.id,
                record_id=record.id,
                reporter_id=current_user.id,
                status='pending',
                hazard_description=description,
                hazard_image_path=image_path,
                deadline=date.today() + timedelta(days=3)
            )
            db.session.add(task)
            db.session.flush()
            
            timeline = RectificationTimeline(
                task_id=task.id,
                user_id=current_user.id,
                action='create',
                description=f'巡检发现隐患：{description if description else "无描述"}'
            )
            db.session.add(timeline)
    
    db.session.commit()
    
    return jsonify({'success': True, 'message': '记录保存成功'})


@app.route('/api/history')
@login_required
def get_history():
    date_str = request.args.get('date')
    if date_str:
        try:
            history_date = datetime.strptime(date_str, '%Y-%m-%d').date()
        except ValueError:
            return jsonify({'error': '无效的日期格式'}), 400
    else:
        history_date = date.today()
    
    records = InspectionRecord.query.filter_by(
        inspection_date=history_date
    ).order_by(InspectionRecord.created_at.desc()).all()
    
    result = []
    for record in records:
        result.append({
            'id': record.id,
            'point_name': record.point.name,
            'inspector_name': record.inspector.real_name,
            'inspection_time': record.inspection_time.strftime('%H:%M'),
            'status': record.status,
            'description': record.description,
            'image_url': url_for('static', filename='uploads/' + record.image_path) if record.image_path else None
        })
    
    return jsonify(result)


@app.route('/api/today-summary')
@login_required
def get_today_summary():
    if current_user.role != 'supervisor':
        return jsonify({'error': '无权限'}), 403
    
    today = date.today()
    all_points = InspectionPoint.query.all()
    
    summary = {
        'total_points': len(all_points),
        'inspected_count': 0,
        'normal_count': 0,
        'hazard_count': 0,
        'pending_count': 0,
        'pending_tasks_count': RectificationTask.query.filter(RectificationTask.status != 'resolved').count(),
        'resolved_tasks_count': RectificationTask.query.filter_by(status='resolved').count(),
        'records': []
    }
    
    for point in all_points:
        status = get_point_status(point.id)
        latest_record = InspectionRecord.query.filter_by(
            point_id=point.id,
            inspection_date=today
        ).order_by(InspectionRecord.created_at.desc()).first()
        
        if latest_record:
            summary['inspected_count'] += 1
            if status == 'normal':
                summary['normal_count'] += 1
            elif status == 'hazard':
                summary['hazard_count'] += 1
            
            summary['records'].append({
                'point_name': point.name,
                'inspector_name': latest_record.inspector.real_name,
                'inspection_time': latest_record.inspection_time.strftime('%H:%M'),
                'status': status,
                'description': latest_record.description
            })
        else:
            summary['pending_count'] += 1
    
    return jsonify(summary)


@app.route('/api/tasks')
@login_required
def get_tasks():
    status_filter = request.args.get('status', 'all')
    
    query = RectificationTask.query.order_by(RectificationTask.created_at.desc())
    
    if status_filter == 'pending':
        query = query.filter(RectificationTask.status == 'pending')
    elif status_filter == 'in_progress':
        query = query.filter(RectificationTask.status == 'in_progress')
    elif status_filter == 'resolved':
        query = query.filter(RectificationTask.status == 'resolved')
    elif status_filter == 'unresolved':
        query = query.filter(RectificationTask.status != 'resolved')
    
    tasks = query.all()
    
    result = []
    for task in tasks:
        result.append({
            'id': task.id,
            'point_id': task.point_id,
            'point_name': task.point.name,
            'record_id': task.record_id,
            'reporter_name': task.reporter.real_name,
            'handler_name': task.handler.real_name if task.handler else None,
            'status': task.status,
            'hazard_description': task.hazard_description,
            'hazard_image_url': url_for('static', filename='uploads/' + task.hazard_image_path) if task.hazard_image_path else None,
            'rectification_measure': task.rectification_measure,
            'rectification_result': task.rectification_result,
            'deadline': task.deadline.strftime('%Y-%m-%d') if task.deadline else None,
            'created_at': task.created_at.strftime('%Y-%m-%d %H:%M'),
            'resolved_at': task.resolved_at.strftime('%Y-%m-%d %H:%M') if task.resolved_at else None,
            'is_overdue': task.deadline and date.today() > task.deadline and task.status != 'resolved'
        })
    
    return jsonify(result)


@app.route('/api/task/<int:task_id>')
@login_required
def get_task(task_id):
    task = RectificationTask.query.get_or_404(task_id)
    
    timelines = []
    for tl in task.timelines:
        timelines.append({
            'id': tl.id,
            'user_name': tl.user.real_name,
            'action': tl.action,
            'description': tl.description,
            'created_at': tl.created_at.strftime('%Y-%m-%d %H:%M')
        })
    
    result = {
        'id': task.id,
        'point_id': task.point_id,
        'point_name': task.point.name,
        'record_id': task.record_id,
        'reporter_name': task.reporter.real_name,
        'handler_name': task.handler.real_name if task.handler else None,
        'handler_id': task.handler_id,
        'status': task.status,
        'hazard_description': task.hazard_description,
        'hazard_image_url': url_for('static', filename='uploads/' + task.hazard_image_path) if task.hazard_image_path else None,
        'rectification_measure': task.rectification_measure,
        'rectification_result': task.rectification_result,
        'rectification_image_url': url_for('static', filename='uploads/' + task.rectification_image_path) if task.rectification_image_path else None,
        'deadline': task.deadline.strftime('%Y-%m-%d') if task.deadline else None,
        'created_at': task.created_at.strftime('%Y-%m-%d %H:%M'),
        'resolved_at': task.resolved_at.strftime('%Y-%m-%d %H:%M') if task.resolved_at else None,
        'timelines': timelines,
        'is_overdue': task.deadline and date.today() > task.deadline and task.status != 'resolved'
    }
    
    return jsonify(result)


@app.route('/api/task/<int:task_id>/handle', methods=['POST'])
@login_required
def handle_task(task_id):
    task = RectificationTask.query.get_or_404(task_id)
    
    if task.status == 'resolved':
        return jsonify({'success': False, 'message': '该任务已完成，无法修改'})
    
    action = request.form.get('action')
    rectification_measure = request.form.get('rectification_measure', '')
    rectification_result = request.form.get('rectification_result', '')
    deadline_str = request.form.get('deadline')
    handler_id = request.form.get('handler_id')
    
    image_path = None
    if 'image' in request.files:
        file = request.files['image']
        if file and file.filename and allowed_file(file.filename):
            filename = secure_filename(file.filename)
            timestamp = datetime.now().strftime('%Y%m%d%H%M%S')
            filename = f"rect_{timestamp}_{filename}"
            file.save(os.path.join(app.config['UPLOAD_FOLDER'], filename))
            image_path = filename
    
    timeline_description = ''
    
    if action == 'assign':
        if handler_id:
            handler = User.query.get(handler_id)
            if handler:
                task.handler_id = handler_id
                task.status = 'in_progress'
                timeline_description = f'任务已分配给：{handler.real_name}'
            else:
                return jsonify({'success': False, 'message': '处理人不存在'})
        else:
            return jsonify({'success': False, 'message': '请选择处理人'})
    
    elif action == 'update_deadline':
        if deadline_str:
            try:
                task.deadline = datetime.strptime(deadline_str, '%Y-%m-%d').date()
                timeline_description = f'整改期限更新为：{deadline_str}'
            except ValueError:
                return jsonify({'success': False, 'message': '无效的日期格式'})
        else:
            return jsonify({'success': False, 'message': '请选择截止日期'})
    
    elif action == 'update_measure':
        if rectification_measure:
            task.rectification_measure = rectification_measure
            timeline_description = f'更新整改措施：{rectification_measure}'
        else:
            return jsonify({'success': False, 'message': '请填写整改措施'})
    
    elif action == 'resolve':
        if not rectification_result:
            return jsonify({'success': False, 'message': '请填写处理结果'})
        
        task.rectification_result = rectification_result
        if image_path:
            task.rectification_image_path = image_path
        task.status = 'resolved'
        task.resolved_at = datetime.now()
        task.handler_id = current_user.id
        timeline_description = f'整改完成：{rectification_result}'
    
    elif action == 'reopen':
        task.status = 'in_progress'
        task.resolved_at = None
        timeline_description = '任务重新打开'
    
    else:
        return jsonify({'success': False, 'message': '无效的操作'})
    
    timeline = RectificationTimeline(
        task_id=task.id,
        user_id=current_user.id,
        action=action,
        description=timeline_description
    )
    db.session.add(timeline)
    db.session.commit()
    
    return jsonify({'success': True, 'message': '操作成功'})


@app.route('/api/users')
@login_required
def get_users():
    users = User.query.all()
    result = []
    for user in users:
        result.append({
            'id': user.id,
            'real_name': user.real_name,
            'role': user.role
        })
    return jsonify(result)


@app.route('/api/export/weekly')
@login_required
def export_weekly():
    if current_user.role != 'supervisor':
        return jsonify({'error': '无权限'}), 403
    
    week_start, week_end = get_week_range()
    
    tasks = RectificationTask.query.filter(
        RectificationTask.created_at >= datetime.combine(week_start, datetime.min.time()),
        RectificationTask.created_at <= datetime.combine(week_end, datetime.max.time())
    ).order_by(RectificationTask.created_at.desc()).all()
    
    output = io.StringIO()
    writer = csv.writer(output)
    
    writer.writerow([
        '序号', '巡检点', '隐患描述', '发现人', '发现时间',
        '整改期限', '处理人', '整改措施', '处理结果', '状态', '完成时间', '是否逾期'
    ])
    
    for i, task in enumerate(tasks, 1):
        is_overdue = task.deadline and date.today() > task.deadline and task.status != 'resolved'
        status_text = {
            'pending': '待处理',
            'in_progress': '处理中',
            'resolved': '已完成'
        }.get(task.status, task.status)
        
        writer.writerow([
            i,
            task.point.name,
            task.hazard_description or '',
            task.reporter.real_name,
            task.created_at.strftime('%Y-%m-%d %H:%M'),
            task.deadline.strftime('%Y-%m-%d') if task.deadline else '',
            task.handler.real_name if task.handler else '',
            task.rectification_measure or '',
            task.rectification_result or '',
            status_text,
            task.resolved_at.strftime('%Y-%m-%d %H:%M') if task.resolved_at else '',
            '是' if is_overdue else '否'
        ])
    
    output.seek(0)
    
    return Response(
        output.getvalue().encode('utf-8-sig'),
        mimetype='text/csv',
        headers={
            'Content-Disposition': f'attachment; filename="整改汇总表_{week_start.strftime("%Y%m%d")}-{week_end.strftime("%Y%m%d")}.csv"'
        }
    )


@app.route('/api/user-info')
@login_required
def get_user_info():
    return jsonify({
        'id': current_user.id,
        'username': current_user.username,
        'real_name': current_user.real_name,
        'role': current_user.role
    })


if __name__ == '__main__':
    with app.app_context():
        init_db()
    app.run(debug=True, host='0.0.0.0', port=5001)
